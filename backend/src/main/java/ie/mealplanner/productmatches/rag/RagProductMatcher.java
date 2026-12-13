package ie.mealplanner.productmatches.rag;

import ie.mealplanner.catalog.Ingredient;
import ie.mealplanner.catalog.PackUnit;
import ie.mealplanner.catalog.Retailer;
import ie.mealplanner.productmatches.ProductMatchesResponse;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.HashSet;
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
 * Hybrid RAG product matcher:
 *   1. Exact-unit deterministic pack pre-filter (kg->G, L->ML, EACH)
 *   2. Cosine vector similarity + core-stem overlap Top-K retrieval (~2 ms over 18k rows)
 *   3. Grounded LLM culinary filter (cached in SQLite rag_cache)
 *   4. Returns ALL suitable products ranked by recipe-quantity pack fit (biggest pack <= requestedQuantity)
 */
public class RagProductMatcher {
    private static final String PROMPT_VERSION = "java-rag-v1";
    private static final int DEFAULT_TOP_K = 20;
    private static final Set<String> STOP_MODIFIERS =
            Set.of("fresh", "raw", "dry", "dried", "plain", "solid", "whole", "fine", "in", "and");
    private static final Pattern NON_ALNUM = Pattern.compile("[^a-z0-9]+");
    private static final Pattern TESCO_EVERYDAY = Pattern.compile("(?i)^tesco(?!\\s+finest\\b)\\b.*");
    private static final Pattern TESCO_ANY = Pattern.compile("(?i)^tesco\\b.*");
    private static final Pattern DUNNES_EVERYDAY = Pattern.compile("(?i)^dunnes(?:\\s+stores)?(?!\\s+simply\\s+better\\b)\\b.*");
    private static final Pattern DUNNES_ANY = Pattern.compile("(?i)^dunnes\\b.*");

    private final SqliteRetailerCatalog sqliteCatalog;
    private final QueryEmbedder queryEmbedder;
    private final RagCulinarySelector culinarySelector;
    private final int topK;
    private final Map<String, float[]> ingredientVectorCache = new ConcurrentHashMap<>();

    public record RetrievedCandidate(
            int index,
            SqliteRetailerCatalog.EmbeddedProduct product,
            ProductPackParser.ParsedPack pack,
            double score) { }

    private record ApprovedCandidate(
            SqliteRetailerCatalog.EmbeddedProduct product,
            ProductPackParser.ParsedPack pack,
            int llmOrder) { }

    public RagProductMatcher(
            SqliteRetailerCatalog sqliteCatalog,
            QueryEmbedder queryEmbedder,
            RagCulinarySelector culinarySelector) {
        this(sqliteCatalog, queryEmbedder, culinarySelector, DEFAULT_TOP_K);
    }

    public RagProductMatcher(
            SqliteRetailerCatalog sqliteCatalog,
            QueryEmbedder queryEmbedder,
            RagCulinarySelector culinarySelector,
            int topK) {
        this.sqliteCatalog = sqliteCatalog;
        this.queryEmbedder = queryEmbedder;
        this.culinarySelector = culinarySelector;
        this.topK = topK;
    }

    public boolean hasEmbeddedProducts() {
        return sqliteCatalog.totalEmbeddedProducts() > 0;
    }

    public List<ProductMatchesResponse.ProductMatch> match(
            Ingredient ingredient,
            BigDecimal requestedQuantity,
            PackUnit requestedUnit,
            List<Retailer> retailers) {
        if (retailers.isEmpty() || !hasEmbeddedProducts()) {
            return List.of();
        }
        float[] queryVector = ingredientVectorCache.computeIfAbsent(
                ingredient.code(), k -> queryEmbedder.embedIngredient(ingredient));
        List<String> coreStems = coreStems(ingredient);

        List<ProductMatchesResponse.ProductMatch> results = new ArrayList<>();
        Set<String> seenUrls = new HashSet<>();

        List<List<ProductMatchesResponse.ProductMatch>> perStore;
        try (ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor()) {
            List<CompletableFuture<List<ProductMatchesResponse.ProductMatch>>> futures = retailers.stream()
                    .map(retailer -> CompletableFuture.supplyAsync(
                            () -> matchSingleRetailer(ingredient, requestedQuantity, requestedUnit, retailer, queryVector, coreStems),
                            executor))
                    .toList();
            perStore = futures.stream().map(CompletableFuture::join).toList();
        }

        for (List<ProductMatchesResponse.ProductMatch> storeMatches : perStore) {
            for (ProductMatchesResponse.ProductMatch pm : storeMatches) {
                if (seenUrls.add(pm.retailerCode() + "\u0000" + pm.productUrl())) {
                    results.add(pm);
                }
            }
        }

        return List.copyOf(results);
    }

    private List<ProductMatchesResponse.ProductMatch> matchSingleRetailer(
            Ingredient ingredient,
            BigDecimal requestedQuantity,
            PackUnit requestedUnit,
            Retailer retailer,
            float[] queryVector,
            List<String> coreStems) {
        List<SqliteRetailerCatalog.EmbeddedProduct> storeProducts =
                sqliteCatalog.productsForRetailer(retailer.code());
        if (storeProducts.isEmpty()) {
            return List.of();
        }

        List<RetrievedCandidate> shortlist = retrieveTopCandidates(
                storeProducts, requestedUnit, queryVector, coreStems);
        if (shortlist.isEmpty()) {
            return List.of();
        }

        String hash = hashShortlist(ingredient, requestedUnit, shortlist);
        SqliteRetailerCatalog.CachedDecision decision = sqliteCatalog
                .getCachedDecision(ingredient.code(), retailer.code(), hash)
                .orElseGet(() -> {
                    var fresh = culinarySelector.selectValidCandidates(ingredient, shortlist);
                    sqliteCatalog.putCachedDecision(ingredient.code(), retailer.code(), hash, fresh);
                    return fresh;
                });

        List<ApprovedCandidate> approved = new ArrayList<>();
        List<Integer> indices = decision.validIndices();
        for (int order = 0; order < indices.size(); order++) {
            int idx = indices.get(order);
            if (idx >= 0 && idx < shortlist.size()) {
                RetrievedCandidate cand = shortlist.get(idx);
                approved.add(new ApprovedCandidate(cand.product(), cand.pack(), order));
            }
        }

        approved.sort((a, b) -> compareApproved(retailer.code(), a, b, requestedQuantity));

        List<ProductMatchesResponse.ProductMatch> storeResults = new ArrayList<>(approved.size());
        Set<String> storeSeen = new HashSet<>();
        for (ApprovedCandidate entry : approved) {
            if (!storeSeen.add(entry.product().productUrl())) {
                continue;
            }
            BigDecimal packQty = entry.pack().packQuantity();
            PackUnit packUnit = entry.pack().packUnit();
            boolean compatible = packQty != null && packUnit == requestedUnit;
            Long packsNeeded = compatible
                    ? requestedQuantity.divide(packQty, 0, RoundingMode.CEILING).longValueExact()
                    : null;
            storeResults.add(new ProductMatchesResponse.ProductMatch(
                    retailer.code(),
                    retailer.name(),
                    entry.product().title(),
                    entry.product().productUrl(),
                    entry.pack().packLabel(),
                    packsNeeded,
                    !compatible,
                    entry.product().verifiedOn()));
        }
        return storeResults;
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
                sim += 0.08 * ((double) hits / coreStems.size());
            }
            scored.add(new RawScored(item, parsed.get(), sim));
        }

        scored.sort(Comparator.comparingDouble(RawScored::score).reversed()
                .thenComparing(s -> s.product().title()));

        int limit = Math.min(topK, scored.size());
        List<RetrievedCandidate> out = new ArrayList<>(limit);
        for (int i = 0; i < limit; i++) {
            RawScored s = scored.get(i);
            out.add(new RetrievedCandidate(i, s.product(), s.pack(), s.score()));
        }
        return out;
    }

    private static int compareApproved(
            String retailerCode, ApprovedCandidate a, ApprovedCandidate b, BigDecimal requestedQuantity) {
        BigDecimal aQty = a.pack().packQuantity();
        BigDecimal bQty = b.pack().packQuantity();
        boolean aFixed = aQty != null;
        boolean bFixed = bQty != null;
        if (aFixed != bFixed) {
            return Boolean.compare(bFixed, aFixed);
        }
        if (aQty != null && bQty != null && aQty.compareTo(bQty) != 0) {
            if (requestedQuantity != null && requestedQuantity.compareTo(BigDecimal.ZERO) > 0) {
                boolean aFits = aQty.compareTo(requestedQuantity) <= 0;
                boolean bFits = bQty.compareTo(requestedQuantity) <= 0;
                if (aFits != bFits) {
                    return aFits ? -1 : 1;
                }
                if (aFits) {
                    // Biggest packQuantity <= requestedQuantity wins
                    return bQty.compareTo(aQty);
                }
            }
            // Fallback when all store packs > requestedQuantity: smallest packQuantity wins
            return aQty.compareTo(bQty);
        }
        int brandCmp = Integer.compare(
                ownBrandRank(retailerCode, b.product().title()),
                ownBrandRank(retailerCode, a.product().title()));
        if (brandCmp != 0) {
            return brandCmp;
        }
        return Integer.compare(a.llmOrder(), b.llmOrder());
    }

    private static int ownBrandRank(String retailerCode, String title) {
        String t = title.trim();
        if ("tesco".equals(retailerCode)) {
            if (TESCO_EVERYDAY.matcher(t).matches()) return 2;
            if (TESCO_ANY.matcher(t).matches()) return 1;
            return 0;
        }
        if ("dunnes".equals(retailerCode)) {
            if (DUNNES_EVERYDAY.matcher(t).matches()) return 2;
            if (DUNNES_ANY.matcher(t).matches()) return 1;
            return 0;
        }
        return 0;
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

    private static String hashShortlist(
            Ingredient ingredient, PackUnit unit, List<RetrievedCandidate> candidates) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            StringBuilder sb = new StringBuilder(PROMPT_VERSION)
                    .append('|').append(ingredient.code())
                    .append('|').append(ingredient.name())
                    .append('|').append(ingredient.form())
                    .append('|').append(unit.name())
                    .append('|').append(ingredient.vegan())
                    .append('|').append(ingredient.vegetarian());
            for (RetrievedCandidate c : candidates) {
                sb.append('|').append(c.product().productUrl()).append(':').append(c.product().title());
            }
            return HexFormat.of().formatHex(md.digest(sb.toString().getBytes(StandardCharsets.UTF_8)));
        } catch (Exception exception) {
            throw new IllegalStateException("SHA-256 unavailable", exception);
        }
    }
}
