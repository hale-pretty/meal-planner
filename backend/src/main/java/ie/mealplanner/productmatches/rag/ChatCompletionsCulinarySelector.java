package ie.mealplanner.productmatches.rag;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import ie.mealplanner.catalog.Ingredient;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import org.springframework.http.MediaType;
import org.springframework.web.client.RestClient;

/**
 * Grounded LLM culinary selector calling DeepSeek or OpenAI /chat/completions with temperature=0
 * and strict JSON output, returning all valid culinary match indices in 0..N-1.
 */
public class ChatCompletionsCulinarySelector implements RagCulinarySelector {
    private static final String SYSTEM_PROMPT = String.join("\n",
            "You match a recipe cooking ingredient to genuine retail grocery products.",
            "Return ONLY a JSON object: {\"validIndices\": [0, 2], \"reason\": \"short explanation\"}.",
            "Rules:",
            "1. Include ONLY candidate indices (0..N-1) that are genuine culinary equivalents for home cooking, ordered purest match first. Return [] if none fit.",
            "2. Accept true synonyms (e.g., \"Plant-based mayonnaise\" matches plain \"Vegan Mayo\" or \"100% Plant Based Mayo\").",
            "3. Strictly enforce diet flags: if vegan=true, reject products with egg, dairy, milk, honey, meat, or fish; if vegetarian=true, reject meat/fish.",
            "4. Strictly enforce physical form: e.g., Almonds (form: ground) matches baking \"Ground Almonds\" ONLY — reject whole/flaked almonds, snack clusters/bars, and almond milk/drinks.",
            "5. Reject flavoured/spiced variants, crisps, ready meals, or sauces unless requested by the ingredient name (e.g., for plain mayo/vegan mayo, reject garlic/chilli/truffle mayo; for plain cheddar, reject black pepper cheddar; for fresh herbs/veg, reject dried/pickled/sauces).");

    private final RestClient client;
    private final ObjectMapper mapper;
    private final String model;

    public ChatCompletionsCulinarySelector(RestClient client, ObjectMapper mapper, String model) {
        this.client = client;
        this.mapper = mapper;
        this.model = model;
    }

    @Override
    public SqliteRetailerCatalog.CachedDecision selectValidCandidates(
            Ingredient ingredient, List<RagProductMatcher.RetrievedCandidate> candidates) {
        if (candidates.isEmpty()) {
            return new SqliteRetailerCatalog.CachedDecision(List.of(), "No unit-compatible candidates");
        }

        var ingPayload = new LinkedHashMap<String, Object>();
        ingPayload.put("code", ingredient.code());
        ingPayload.put("name", ingredient.name());
        ingPayload.put("form", ingredient.form());
        ingPayload.put("vegan", ingredient.vegan());
        ingPayload.put("vegetarian", ingredient.vegetarian());

        List<Map<String, Object>> candPayload = candidates.stream().map(c -> {
            var m = new LinkedHashMap<String, Object>();
            m.put("index", c.index());
            m.put("title", c.product().title());
            m.put("category", c.product().category());
            m.put("pack", c.pack().packLabel());
            return (Map<String, Object>) m;
        }).toList();

        String userContent;
        try {
            userContent = mapper.writeValueAsString(Map.of(
                    "ingredient", ingPayload,
                    "candidates", candPayload));
        } catch (Exception exception) {
            throw new IllegalStateException("Failed to serialize RAG candidate payload", exception);
        }

        Map<String, Object> requestBody = Map.of(
                "model", model,
                "temperature", 0,
                "response_format", Map.of("type", "json_object"),
                "messages", List.of(
                        Map.of("role", "system", "content", SYSTEM_PROMPT),
                        Map.of("role", "user", "content", userContent)));

        RuntimeException lastFailure = null;
        for (int attempt = 0; attempt < 2; attempt++) {
            try {
                String rawBody = client.post()
                        .uri("/chat/completions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .body(requestBody)
                        .retrieve()
                        .body(String.class);
                return parseDecision(rawBody, candidates.size());
            } catch (RuntimeException exception) {
                lastFailure = exception;
            }
        }
        throw lastFailure;
    }

    private SqliteRetailerCatalog.CachedDecision parseDecision(String rawBody, int candidateCount) {
        try {
            JsonNode root = mapper.readTree(rawBody);
            String content = root.path("choices").path(0).path("message").path("content").asText("");
            String cleaned = content.replaceFirst("(?i)^```json\\s*", "").replaceFirst("\\s*```$", "").trim();
            JsonNode decision = mapper.readTree(cleaned);

            JsonNode indicesNode = decision.get("validIndices");
            if (indicesNode == null || !indicesNode.isArray()) {
                throw new IllegalStateException("Missing validIndices array in LLM response");
            }
            var seen = new LinkedHashSet<Integer>();
            for (JsonNode item : indicesNode) {
                if (item.isIntegralNumber()) {
                    int idx = item.intValue();
                    if (idx >= 0 && idx < candidateCount) {
                        seen.add(idx);
                    }
                }
            }
            String reason = decision.path("reason").asText("Matched by RAG").trim();
            if (reason.isEmpty()) {
                reason = "Matched by RAG";
            } else if (reason.length() > 300) {
                reason = reason.substring(0, 300);
            }
            return new SqliteRetailerCatalog.CachedDecision(new ArrayList<>(seen), reason);
        } catch (Exception exception) {
            throw new IllegalStateException("Invalid RAG LLM JSON response", exception);
        }
    }
}
