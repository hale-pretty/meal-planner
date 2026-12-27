package ie.mealplanner.productmatches.rag;

import ie.mealplanner.catalog.Ingredient;
import ie.mealplanner.catalog.PackUnit;
import ie.mealplanner.catalog.Retailer;
import ie.mealplanner.productmatches.ProductMatchesRequest;
import ie.mealplanner.productmatches.ProductMatchesResponse;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

/**
 * Single-call Holistic RAG Shopping Assistant matcher:
 *   1. Exact-unit deterministic pack pre-filter (kg->G, L->ML, EACH) + cosine similarity Top-K per store (~10 ms)
 *   2. Exact pack/leftover arithmetic pre-computed in Java for every candidate
 *   3. 1 single whole-basket LLM Shopping Assistant call (cached in SQLite rag_basket_cache)
 *   4. Preserves LLM preference-ranked order (#1 recommended=true pick first, followed by alternatives)
 */
public class RagProductMatcher {
    private static final String PROMPT_VERSION = "java-rag-assistant-v5";
    private static final int DEFAULT_TOP_K_PER_STORE = 15;
    private static final Set<String> STOP_MODIFIERS =
            Set.of("fresh", "raw", "dry", "dried", "plain", "solid", "whole", "fine", "in", "and");
    private static final Pattern NON_ALNUM = Pattern.compile("[^a-z0-9]+");

    private final SqliteRetailerCatalog sqliteCatalog;
    private final QueryEmbedder queryEmbedder;
    private final RagCulinarySelector culinarySelector;
    private final String defaultShopperPreference;
    private final int topKPerStore;
    private final List<List<String>> synonymGroups;
    private final Map<String, float[]> ingredientVectorCache = new ConcurrentHashMap<>();

    public record RetrievedCandidate(
            int index,
            SqliteRetailerCatalog.EmbeddedProduct product,
            ProductPackParser.ParsedPack pack,
            double score) { }

    public RagProductMatcher(
            SqliteRetailerCatalog sqliteCatalog,
            QueryEmbedder queryEmbedder,
            RagCulinarySelector culinarySelector) {
        this(sqliteCatalog, queryEmbedder, culinarySelector,
                RagCulinarySelector.DEFAULT_SHOPPER_PREFERENCE, DEFAULT_TOP_K_PER_STORE);
    }

    public RagProductMatcher(
            SqliteRetailerCatalog sqliteCatalog,
            QueryEmbedder queryEmbedder,
            RagCulinarySelector culinarySelector,
            int topKPerStore) {
        this(sqliteCatalog, queryEmbedder, culinarySelector,
                RagCulinarySelector.DEFAULT_SHOPPER_PREFERENCE, topKPerStore);
    }

    public RagProductMatcher(
            SqliteRetailerCatalog sqliteCatalog,
            QueryEmbedder queryEmbedder,
            RagCulinarySelector culinarySelector,
            String defaultShopperPreference,
            int topKPerStore) {
        this(sqliteCatalog, queryEmbedder, culinarySelector, defaultShopperPreference, topKPerStore, List.of());
    }

    public RagProductMatcher(
            SqliteRetailerCatalog sqliteCatalog,
            QueryEmbedder queryEmbedder,
            RagCulinarySelector culinarySelector,
            String defaultShopperPreference,
            int topKPerStore,
            List<List<String>> synonymGroups) {
        this.sqliteCatalog = sqliteCatalog;
        this.queryEmbedder = queryEmbedder;
        this.culinarySelector = culinarySelector;
        this.defaultShopperPreference = (defaultShopperPreference == null || defaultShopperPreference.isBlank())
                ? RagCulinarySelector.DEFAULT_SHOPPER_PREFERENCE
                : defaultShopperPreference.trim();
        this.topKPerStore = topKPerStore;
        this.synonymGroups = synonymGroups == null ? List.of() : List.copyOf(synonymGroups);
    }

    public boolean hasEmbeddedProducts() {
        return sqliteCatalog.totalEmbeddedProducts() > 0;
    }

    public ProductMatchesResponse matchBasket(
            ProductMatchesRequest request,
            List<Ingredient> resolvedIngredients,
            List<Retailer> targetRetailers) {
        if (request.items().isEmpty()) {
            return new ProductMatchesResponse(List.of());
        }
        if (targetRetailers.isEmpty() || !hasEmbeddedProducts()) {
            return new ProductMatchesResponse(request.items().stream()
                    .map(i -> new ProductMatchesResponse.IngredientMatches(i.key(), i.ingredientCode(), List.of()))
                    .toList());
        }

        String activePreference = (request.shopperPreference() != null && !request.shopperPreference().isBlank())
                ? request.shopperPreference().trim()
                : defaultShopperPreference;

        // Stage 1: Fast local vector retrieval + exact pack/leftover math across all items in parallel
        List<RagCulinarySelector.BasketItemInput> itemInputs;
        try (ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor()) {
            List<CompletableFuture<RagCulinarySelector.BasketItemInput>> futures = new ArrayList<>();
            for (int i = 0; i < request.items().size(); i++) {
                ProductMatchesRequest.Item item = request.items().get(i);
                Ingredient ingredient = resolvedIngredients.get(i);
                PackUnit requestedUnit = PackUnit.valueOf(item.unit().trim().toUpperCase(Locale.ROOT));
                futures.add(CompletableFuture.supplyAsync(
                        () -> retrieveCandidatesForItem(item, ingredient, requestedUnit, targetRetailers),
                        executor));
            }
            itemInputs = futures.stream().map(CompletableFuture::join).toList();
        }

        boolean anyCandidates = itemInputs.stream().anyMatch(item -> !item.candidates().isEmpty());
        if (!anyCandidates) {
            return new ProductMatchesResponse(request.items().stream()
                    .map(i -> new ProductMatchesResponse.IngredientMatches(i.key(), i.ingredientCode(), List.of()))
                    .toList());
        }

        // Stage 2: 1 single whole-basket cache lookup or 1 single LLM Shopping Assistant call
        var promptInput = new RagCulinarySelector.BasketPromptInput(request.recipe(), activePreference, itemInputs);
        String basketHash = hashBasket(promptInput);
        SqliteRetailerCatalog.BasketDecision decision = sqliteCatalog
                .getCachedBasketDecision(basketHash)
                .orElseGet(() -> {
                    var fresh = culinarySelector.selectForBasket(promptInput);
                    sqliteCatalog.putCachedBasketDecision(basketHash, fresh);
                    return fresh;
                });

        // Stage 3: Build response preserving exact LLM preference-ranked order (#1 recommended first)
        Map<String, SqliteRetailerCatalog.ItemDecision> decisionByKey = new HashMap<>();
        if (decision.items() != null) {
            for (SqliteRetailerCatalog.ItemDecision d : decision.items()) {
                decisionByKey.put(d.key(), d);
            }
        }

        List<ProductMatchesResponse.IngredientMatches> outItems = new ArrayList<>(itemInputs.size());
        for (RagCulinarySelector.BasketItemInput itemInput : itemInputs) {
            SqliteRetailerCatalog.ItemDecision itemDecision = decisionByKey.get(itemInput.key());
            Map<String, RagCulinarySelector.BasketCandidate> candById = new LinkedHashMap<>();
            for (RagCulinarySelector.BasketCandidate c : itemInput.candidates()) {
                candById.put(c.id(), c);
            }

            List<ProductMatchesResponse.ProductMatch> matches = new ArrayList<>();
            Set<String> seenStoreUrls = new HashSet<>();

            if (itemDecision != null) {
                if (itemDecision.recommendedId() != null) {
                    RagCulinarySelector.BasketCandidate rec = candById.get(itemDecision.recommendedId());
                    if (rec != null && seenStoreUrls.add(rec.retailer().code() + "\u0000" + rec.product().productUrl())) {
                        matches.add(toProductMatch(rec, true));
                    }
                }
                if (itemDecision.alternativeIds() != null) {
                    for (String altId : itemDecision.alternativeIds()) {
                        RagCulinarySelector.BasketCandidate alt = candById.get(altId);
                        if (alt != null && seenStoreUrls.add(alt.retailer().code() + "\u0000" + alt.product().productUrl())) {
                            matches.add(toProductMatch(alt, false));
                        }
                    }
                }
            }

            String reason = (!matches.isEmpty() && itemDecision != null) ? itemDecision.reason() : null;
            outItems.add(new ProductMatchesResponse.IngredientMatches(
                    itemInput.key(),
                    itemInput.ingredient().code(),
                    List.copyOf(matches),
                    reason));
        }

        return new ProductMatchesResponse(List.copyOf(outItems), decision.assistantNote());
    }

    private RagCulinarySelector.BasketItemInput retrieveCandidatesForItem(
            ProductMatchesRequest.Item item,
            Ingredient ingredient,
            PackUnit requestedUnit,
            List<Retailer> targetRetailers) {
        float[] queryVector = ingredientVectorCache.computeIfAbsent(
                ingredient.code(), k -> queryEmbedder.embedIngredient(ingredient));
        List<String> coreStems = coreStems(ingredient);
        BigDecimal neededQty = cleanDecimal(item.quantity());

        List<RagCulinarySelector.BasketCandidate> merged = new ArrayList<>();
        int nextId = 0;

        for (Retailer retailer : targetRetailers) {
            List<SqliteRetailerCatalog.EmbeddedProduct> storeProducts =
                    sqliteCatalog.productsForRetailer(retailer.code());
            if (storeProducts.isEmpty()) {
                continue;
            }
            List<RetrievedCandidate> top = retrieveTopCandidates(
                    storeProducts, requestedUnit, queryVector, coreStems);
            for (RetrievedCandidate cand : top) {
                BigDecimal packQty = cleanDecimal(cand.pack().packQuantity());
                boolean compatible = packQty != null && cand.pack().packUnit() == requestedUnit;
                Long packsNeeded = compatible
                        ? neededQty.divide(packQty, 0, RoundingMode.CEILING).longValueExact()
                        : null;
                Boolean fitsUnderNeeded = compatible
                        ? packQty.compareTo(neededQty) <= 0
                        : null;
                BigDecimal leftover = compatible
                        ? cleanDecimal(packQty.multiply(BigDecimal.valueOf(packsNeeded)).subtract(neededQty))
                        : null;

                merged.add(new RagCulinarySelector.BasketCandidate(
                        "c" + (nextId++),
                        retailer,
                        cand.product(),
                        cand.pack(),
                        packsNeeded,
                        fitsUnderNeeded,
                        leftover,
                        cand.score()));
            }
        }

        return new RagCulinarySelector.BasketItemInput(
                item.key(),
                ingredient,
                neededQty,
                requestedUnit,
                item.note(),
                List.copyOf(merged));
    }

    private static ProductMatchesResponse.ProductMatch toProductMatch(
            RagCulinarySelector.BasketCandidate candidate, boolean recommended) {
        boolean manualCheck = candidate.packsNeeded() == null;
        return new ProductMatchesResponse.ProductMatch(
                candidate.retailer().code(),
                candidate.retailer().name(),
                candidate.product().title(),
                candidate.product().productUrl(),
                candidate.pack().packLabel(),
                candidate.packsNeeded(),
                manualCheck,
                candidate.product().verifiedOn(),
                recommended);
    }

    List<RetrievedCandidate> retrieveTopCandidates(
            List<SqliteRetailerCatalog.EmbeddedProduct> storeProducts,
            PackUnit requestedUnit,
            float[] queryVector,
            List<String> coreStems) {
        record RawScored(SqliteRetailerCatalog.EmbeddedProduct product, ProductPackParser.ParsedPack pack, double score) { }
        List<RawScored> scored = new ArrayList<>();

        for (SqliteRetailerCatalog.EmbeddedProduct item : storeProducts) {
            var parsed = ProductPackParser.parse(item.title(), requestedUnit);
            if (parsed.isEmpty()) {
                continue;
            }
            double sim = dotProduct(queryVector, item.vector());
            if (!coreStems.isEmpty()) {
                Set<String> titleTokens = tokenizeStems(item.title());
                int hits = 0;
                for (String stem : coreStems) {
                    if (titleTokens.contains(stem)) {
                        hits++;
                    }
                }
                double boost = (double) hits / coreStems.size();
                if (boost < 1.0 && matchesSynonymGroup(coreStems, titleTokens)) {
                    boost = 1.0;
                }
                sim += 0.08 * boost;
            }
            scored.add(new RawScored(item, parsed.get(), sim));
        }

        scored.sort(Comparator.comparingDouble(RawScored::score).reversed()
                .thenComparing(s -> s.product().title()));

        int limit = Math.min(topKPerStore, scored.size());
        List<RetrievedCandidate> out = new ArrayList<>(limit);
        for (int i = 0; i < limit; i++) {
            RawScored s = scored.get(i);
            out.add(new RetrievedCandidate(i, s.product(), s.pack(), s.score()));
        }
        return out;
    }

    private static BigDecimal cleanDecimal(BigDecimal value) {
        if (value == null) {
            return null;
        }
        BigDecimal stripped = value.stripTrailingZeros();
        return stripped.scale() < 0 ? stripped.setScale(0) : stripped;
    }

    private static double dotProduct(float[] a, float[] b) {
        int len = Math.min(a.length, b.length);
        double sum = 0.0;
        for (int i = 0; i < len; i++) {
            sum += (double) a[i] * b[i];
        }
        return sum;
    }

    private static List<String> coreStems(Ingredient ingredient) {
        String text = (ingredient.name() + " " + (ingredient.form() == null ? "" : ingredient.form()))
                .toLowerCase(Locale.ROOT);
        List<String> stems = new ArrayList<>();
        for (String w : NON_ALNUM.split(text)) {
            if (w.length() > 1 && !STOP_MODIFIERS.contains(w)) {
                stems.add(stemToken(w));
            }
        }
        return stems;
    }

    private boolean matchesSynonymGroup(List<String> queryStems, Set<String> titleTokens) {
        if (synonymGroups.isEmpty()) {
            return false;
        }
        Set<String> querySet = Set.copyOf(queryStems);
        for (List<String> group : synonymGroups) {
            boolean queryMatches = false;
            boolean titleMatches = false;
            for (String phrase : group) {
                List<String> phraseStems = phraseStems(phrase);
                if (!queryMatches && querySet.containsAll(phraseStems)) {
                    queryMatches = true;
                }
                if (!titleMatches && titleTokens.containsAll(phraseStems)) {
                    titleMatches = true;
                }
            }
            if (queryMatches && titleMatches) {
                return true;
            }
        }
        return false;
    }

    private static List<String> phraseStems(String phrase) {
        List<String> stems = new ArrayList<>();
        for (String word : NON_ALNUM.split(phrase.toLowerCase(Locale.ROOT))) {
            if (!word.isEmpty()) {
                stems.add(stemToken(word));
            }
        }
        return stems;
    }

    private static Set<String> tokenizeStems(String text) {
        String ascii = Normalizer.normalize(text, Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "")
                .toLowerCase(Locale.ROOT);
        Set<String> tokens = new HashSet<>();
        for (String w : NON_ALNUM.split(ascii)) {
            if (!w.isEmpty()) {
                tokens.add(w);
                tokens.add(stemToken(w));
            }
        }
        return tokens;
    }

    static String stemToken(String word) {
        String w = word.toLowerCase(Locale.ROOT);
        if (w.length() <= 3) return w;
        if (w.endsWith("oes") && w.length() > 4) return w.substring(0, w.length() - 2);
        if (w.endsWith("ies") && w.length() > 4) return w.substring(0, w.length() - 3) + "y";
        if (w.endsWith("ves") && w.length() > 4) return w.substring(0, w.length() - 3) + "f";
        if (w.endsWith("ches") || w.endsWith("shes") || w.endsWith("sses") || w.endsWith("xes")) {
            return w.substring(0, w.length() - 2);
        }
        if (w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("us")) {
            return w.substring(0, w.length() - 1);
        }
        return w;
    }

    private static String hashBasket(RagCulinarySelector.BasketPromptInput input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            StringBuilder sb = new StringBuilder(PROMPT_VERSION)
                    .append('|').append(input.shopperPreference());
            if (input.recipe() != null) {
                sb.append("|R:")
                        .append(input.recipe().code()).append(':')
                        .append(input.recipe().name()).append(':')
                        .append(input.recipe().cuisine()).append(':')
                        .append(input.recipe().servings()).append(':')
                        .append(input.recipe().diet()).append(':')
                        .append(input.recipe().mealCount()).append(':')
                        .append(input.recipe().planDays());
            }
            for (RagCulinarySelector.BasketItemInput item : input.items()) {
                sb.append("|I:")
                        .append(item.key()).append(':')
                        .append(item.ingredient().code()).append(':')
                        .append(item.neededQuantity().toPlainString()).append(':')
                        .append(item.unit().name()).append(':')
                        .append(item.note() == null ? "" : item.note()).append(':')
                        .append(item.ingredient().vegan()).append(':')
                        .append(item.ingredient().vegetarian());
                for (RagCulinarySelector.BasketCandidate c : item.candidates()) {
                    sb.append("|C:")
                            .append(c.id()).append(':')
                            .append(c.retailer().code()).append(':')
                            .append(c.product().productUrl()).append(':')
                            .append(c.product().title()).append(':')
                            .append(c.pack().packLabel());
                }
            }
            return HexFormat.of().formatHex(md.digest(sb.toString().getBytes(StandardCharsets.UTF_8)));
        } catch (Exception exception) {
            throw new IllegalStateException("SHA-256 unavailable", exception);
        }
    }
}
