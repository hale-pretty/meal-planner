package ie.mealplanner.productmatches.rag;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.SocketTimeoutException;
import java.net.http.HttpTimeoutException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.TimeoutException;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

/**
 * Single-call holistic LLM Shopping Assistant calling DeepSeek or OpenAI /chat/completions
 * with temperature=0 and strict JSON output across the entire recipe basket.
 */
public class ChatCompletionsCulinarySelector implements RagCulinarySelector {
    private static final Logger log = LoggerFactory.getLogger(ChatCompletionsCulinarySelector.class);
    private static final String SYSTEM_PROMPT = String.join("\n",
            "You are a smart personal grocery Shopping Assistant in Ireland shopping across Dunnes Stores (\"dunnes\"), Tesco Ireland (\"tesco\"), and Asia Market (\"asia-market\").",
            "Given a recipe context, the user's personal shopperPreference rules, and pre-filtered store candidates with exact pack math for every ingredient in the basket, choose the best #1 recommended product and rank all other genuinely suitable alternatives for each ingredient in ONE JSON response.",
            "Return ONLY a JSON object matching this exact schema:",
            "{",
            "  \"assistantNote\": \"1 concise sentence summarizing store & brand choices for this meal\",",
            "  \"items\": [",
            "    {",
            "      \"key\": \"exact item key from input\",",
            "      \"recommendedId\": \"c2\",",
            "      \"alternativeIds\": [\"c0\", \"c5\"],",
            "      \"reason\": \"short 1-line explanation of why #1 fits preference + recipe quantity\"",
            "    }",
            "  ]",
            "}",
            "Rules:",
            "1. Culinary & dish accuracy: Use recipe (name, cuisine, servings, diet) and each ingredient's form + note to include ONLY genuine home-cooking equivalents. Accept true synonyms (e.g., \"Plant-based mayonnaise\" matches plain \"Vegan Mayo\" or \"100% Plant Based Mayo\").",
            "2. Strict diet & physical form safety: If vegan=true (or recipe.diet=\"vegan\"), strictly reject products with egg, dairy, milk, cheese, butter, honey, meat, or fish. If vegetarian=true, reject meat/fish. Strictly enforce physical form (e.g., Almonds form=ground matches baking \"Ground Almonds\" ONLY — reject whole/flaked almonds, snack clusters/bars, and almond milk/drinks). Reject crisps, ready meals, or unrequested flavoured variants (e.g., reject garlic/chilli/truffle mayo when plain mayo is needed).",
            "3. Follow shopperPreference strictly when choosing recommendedId (#1 pick) and ordering alternativeIds: obey store priority (e.g., Asia Market first for Asian specialty items; Dunnes Simply Better -> regular Dunnes -> Tesco for everyday groceries) and pack-size fit (ALWAYS rank valid fitsUnderNeeded=true options ahead of fitsUnderNeeded=false options, picking the BIGGEST packQty <= neededQuantity; ONLY fall back to the SMALLEST packQty > neededQuantity when no valid fitsUnderNeeded=true option exists).",
            "4. Multi-meal consolidation: when recipe.mealCount > 1, optimize for a multi-day weekly shop — consolidate everyday groceries onto the primary store (Dunnes, then Tesco) to avoid unnecessary single-item store trips, while still using Asia Market for Asian specialty items and sizing packs to the merged weekly neededQuantity.",
            "5. Never put invalid culinary mismatches into alternativeIds. If no candidate is a genuine culinary match for an item, set \"recommendedId\": null and \"alternativeIds\": [].");

    private final RestClient client;
    private final ObjectMapper mapper;
    private final String model;

    public ChatCompletionsCulinarySelector(RestClient client, ObjectMapper mapper, String model) {
        this.client = client;
        this.mapper = mapper;
        this.model = model;
    }

    private static final int MAX_ITEMS_PER_CALL = 20;

    @Override
    public SqliteRetailerCatalog.BasketDecision selectForBasket(BasketPromptInput input) {
        List<BasketItemInput> activeItems = input.items().stream()
                .filter(item -> !item.candidates().isEmpty())
                .toList();
        if (activeItems.isEmpty()) {
            return new SqliteRetailerCatalog.BasketDecision(
                    null,
                    input.items().stream()
                            .map(i -> new SqliteRetailerCatalog.ItemDecision(i.key(), null, List.of(), null))
                            .toList());
        }

        if (activeItems.size() <= MAX_ITEMS_PER_CALL) {
            return selectBatch(input.recipe(), input.shopperPreference(), activeItems, input.items());
        }

        List<List<BasketItemInput>> batches = new ArrayList<>();
        for (int i = 0; i < activeItems.size(); i += MAX_ITEMS_PER_CALL) {
            batches.add(activeItems.subList(i, Math.min(activeItems.size(), i + MAX_ITEMS_PER_CALL)));
        }

        List<SqliteRetailerCatalog.BasketDecision> batchResults;
        try (var executor = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
            var futures = batches.stream()
                    .map(batch -> java.util.concurrent.CompletableFuture.supplyAsync(
                            () -> selectBatch(input.recipe(), input.shopperPreference(), batch, batch),
                            executor))
                    .toList();
            batchResults = futures.stream().map(java.util.concurrent.CompletableFuture::join).toList();
        }

        Map<String, SqliteRetailerCatalog.ItemDecision> mergedByKey = new LinkedHashMap<>();
        String assistantNote = null;
        for (SqliteRetailerCatalog.BasketDecision res : batchResults) {
            if (assistantNote == null && res.assistantNote() != null && !res.assistantNote().isBlank()) {
                assistantNote = res.assistantNote();
            }
            if (res.items() != null) {
                for (SqliteRetailerCatalog.ItemDecision item : res.items()) {
                    mergedByKey.put(item.key(), item);
                }
            }
        }
        List<SqliteRetailerCatalog.ItemDecision> ordered = input.items().stream()
                .map(i -> mergedByKey.getOrDefault(
                        i.key(), new SqliteRetailerCatalog.ItemDecision(i.key(), null, List.of(), null)))
                .toList();
        return new SqliteRetailerCatalog.BasketDecision(assistantNote, ordered);
    }

    private SqliteRetailerCatalog.BasketDecision selectBatch(
            ie.mealplanner.productmatches.ProductMatchesRequest.RecipeContext recipe,
            String shopperPreference,
            List<BasketItemInput> activeItems,
            List<BasketItemInput> expectedItems) {
        var rootPayload = new LinkedHashMap<String, Object>();
        if (recipe != null) {
            var recipeMap = new LinkedHashMap<String, Object>();
            if (recipe.code() != null) recipeMap.put("code", recipe.code());
            if (recipe.name() != null) recipeMap.put("name", recipe.name());
            if (recipe.cuisine() != null) recipeMap.put("cuisine", recipe.cuisine());
            if (recipe.servings() != null) recipeMap.put("servings", recipe.servings());
            if (recipe.diet() != null) recipeMap.put("diet", recipe.diet());
            if (recipe.mealCount() != null) recipeMap.put("mealCount", recipe.mealCount());
            if (recipe.planDays() != null) recipeMap.put("planDays", recipe.planDays());
            if (!recipeMap.isEmpty()) {
                rootPayload.put("recipe", recipeMap);
            }
        }
        rootPayload.put("shopperPreference", shopperPreference);

        List<Map<String, Object>> itemsPayload = activeItems.stream().map(item -> {
            var ingMap = new LinkedHashMap<String, Object>();
            ingMap.put("code", item.ingredient().code());
            ingMap.put("name", item.ingredient().name());
            ingMap.put("form", item.ingredient().form());
            ingMap.put("neededQuantity", item.neededQuantity());
            ingMap.put("unit", item.unit().name());
            if (item.note() != null && !item.note().isBlank()) {
                ingMap.put("note", item.note().trim());
            }
            ingMap.put("vegan", item.ingredient().vegan());
            ingMap.put("vegetarian", item.ingredient().vegetarian());

            List<String> cands = item.candidates().stream().map(c -> {
                String packInfo = c.pack().packQuantity() != null
                        ? "packQty=" + c.pack().packQuantity().toPlainString() + item.unit().name()
                                + "|fitsUnderNeeded=" + c.fitsUnderNeeded()
                                + "|packsNeeded=" + c.packsNeeded()
                                + "|leftover=" + c.leftoverQuantity().toPlainString() + item.unit().name()
                        : "packLabel=" + c.pack().packLabel();
                return c.id() + "|store=" + c.retailer().code() + "|" + c.product().title() + "|" + packInfo;
            }).toList();

            var im = new LinkedHashMap<String, Object>();
            im.put("key", item.key());
            im.put("ingredient", ingMap);
            im.put("candidates", cands);
            return (Map<String, Object>) im;
        }).toList();
        rootPayload.put("items", itemsPayload);

        String userContent;
        try {
            userContent = mapper.writeValueAsString(rootPayload);
        } catch (Exception exception) {
            throw new IllegalStateException("Failed to serialize RAG basket payload", exception);
        }

        var requestBody = new LinkedHashMap<String, Object>();
        requestBody.put("model", model);
        if (!isReasoningModel(model)) {
            requestBody.put("temperature", 0);
            requestBody.put("max_tokens", Math.min(4000, Math.max(1200, activeItems.size() * 140)));
        }
        requestBody.put("response_format", Map.of("type", "json_object"));
        requestBody.put("messages", List.of(
                Map.of("role", "system", "content", SYSTEM_PROMPT),
                Map.of("role", "user", "content", userContent)));

        RuntimeException lastFailure = null;
        for (int attempt = 0; attempt < 2; attempt++) {
            long startedNs = System.nanoTime();
            try {
                String rawBody = client.post()
                        .uri("/chat/completions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .body(requestBody)
                        .retrieve()
                        .body(String.class);
                SqliteRetailerCatalog.BasketDecision parsed = parseBasketDecision(rawBody, expectedItems);
                long elapsedMs = (System.nanoTime() - startedNs) / 1_000_000L;
                log.info("RAG shopping assistant matched {} basket items in {} ms (model={}).",
                        activeItems.size(), elapsedMs, model);
                return parsed;
            } catch (RuntimeException exception) {
                long elapsedMs = (System.nanoTime() - startedNs) / 1_000_000L;
                String detail = (exception instanceof RestClientResponseException rre)
                        ? "HTTP " + rre.getStatusCode().value() + " " + rre.getResponseBodyAsString()
                        : (exception.getCause() != null ? exception.getCause().getClass().getSimpleName() : "no-cause");
                log.warn("RAG shopping assistant attempt {} failed after {} ms ({}: {})",
                        attempt + 1, elapsedMs, exception.getClass().getSimpleName(), detail);
                lastFailure = exception;
                if (exception instanceof HttpClientErrorException || isTimeout(exception)) {
                    break;
                }
            }
        }
        throw lastFailure;
    }

    private static boolean isReasoningModel(String model) {
        String m = model == null ? "" : model.trim().toLowerCase(Locale.ROOT);
        return m.contains("reasoner")
                || m.startsWith("gpt-5")
                || m.startsWith("o1")
                || m.startsWith("o3")
                || m.startsWith("o4");
    }

    private static boolean isTimeout(Throwable throwable) {
        for (Throwable cur = throwable; cur != null; cur = cur.getCause()) {
            if (cur instanceof HttpTimeoutException
                    || cur instanceof SocketTimeoutException
                    || cur instanceof TimeoutException) {
                return true;
            }
        }
        return false;
    }

    private SqliteRetailerCatalog.BasketDecision parseBasketDecision(
            String rawBody, List<BasketItemInput> requestedItems) {
        try {
            JsonNode root = mapper.readTree(rawBody);
            String content = root.path("choices").path(0).path("message").path("content").asText("");
            String cleaned = content.replaceFirst("(?i)^```json\\s*", "").replaceFirst("\\s*```$", "").trim();
            JsonNode decision = mapper.readTree(cleaned);

            JsonNode itemsNode = decision.get("items");
            if (itemsNode == null || !itemsNode.isArray()) {
                throw new IllegalStateException("Missing items array in Shopping Assistant LLM response");
            }

            Map<String, Set<String>> validIdsByKey = new HashMap<>();
            for (BasketItemInput item : requestedItems) {
                validIdsByKey.put(
                        item.key(),
                        item.candidates().stream().map(BasketCandidate::id).collect(Collectors.toSet()));
            }

            Map<String, SqliteRetailerCatalog.ItemDecision> parsedByKey = new HashMap<>();
            for (JsonNode itemNode : itemsNode) {
                String key = itemNode.path("key").asText("").trim();
                Set<String> validIds = validIdsByKey.get(key);
                if (validIds == null) {
                    continue;
                }

                String recRaw = itemNode.path("recommendedId").isNull()
                        ? null
                        : itemNode.path("recommendedId").asText("").trim();
                String recommendedId = (recRaw != null && !recRaw.isEmpty() && validIds.contains(recRaw))
                        ? recRaw
                        : null;

                var altSeen = new LinkedHashSet<String>();
                JsonNode altsNode = itemNode.get("alternativeIds");
                if (altsNode != null && altsNode.isArray()) {
                    for (JsonNode alt : altsNode) {
                        if (alt.isTextual()) {
                            String id = alt.asText().trim();
                            if (validIds.contains(id) && !id.equals(recommendedId)) {
                                altSeen.add(id);
                            }
                        }
                    }
                }

                // If LLM omitted recommendedId or gave an unknown ID, promote first valid alternative if any
                List<String> alternatives = new ArrayList<>(altSeen);
                if (recommendedId == null && !alternatives.isEmpty()) {
                    recommendedId = alternatives.removeFirst();
                }

                String reason = trimNullable(itemNode.path("reason").asText(null), 300);
                parsedByKey.put(key, new SqliteRetailerCatalog.ItemDecision(
                        key, recommendedId, List.copyOf(alternatives), reason));
            }

            List<SqliteRetailerCatalog.ItemDecision> ordered = requestedItems.stream()
                    .map(req -> parsedByKey.getOrDefault(
                            req.key(),
                            new SqliteRetailerCatalog.ItemDecision(req.key(), null, List.of(), null)))
                    .toList();

            String assistantNote = trimNullable(decision.path("assistantNote").asText(null), 300);
            return new SqliteRetailerCatalog.BasketDecision(assistantNote, ordered);
        } catch (Exception exception) {
            throw new IllegalStateException("Invalid RAG Shopping Assistant JSON response", exception);
        }
    }

    private static String trimNullable(String value, int maxLen) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        return trimmed.length() > maxLen ? trimmed.substring(0, maxLen) : trimmed;
    }
}
