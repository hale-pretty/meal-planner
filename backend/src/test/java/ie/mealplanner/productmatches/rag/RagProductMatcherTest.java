package ie.mealplanner.productmatches.rag;

import com.fasterxml.jackson.databind.ObjectMapper;
import ie.mealplanner.catalog.CatalogLibrary;
import ie.mealplanner.catalog.Ingredient;
import ie.mealplanner.catalog.PackUnit;
import ie.mealplanner.catalog.Retailer;
import ie.mealplanner.productmatches.ProductMatchesRequest;
import ie.mealplanner.productmatches.ProductMatchesResponse;
import ie.mealplanner.productmatches.ProductMatchesService;
import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.Statement;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import static org.assertj.core.api.Assertions.assertThat;

class RagProductMatcherTest {
    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final Retailer DUNNES =
            new Retailer("dunnes", "Dunnes Stores", "https://www.dunnesstoresgrocery.com");
    private static final Ingredient PLANT_MAYO =
            new Ingredient("plant-based-mayonnaise", "Plant-based mayonnaise", null, PackUnit.G, true, true);
    private static final Ingredient GROUND_ALMONDS =
            new Ingredient("almonds-ground", "Almonds", "ground", PackUnit.G, true, true);

    @Test
    void parsesExactUnitsConvertsKgAndLitresAndRejectsCrossUnitMismatches() {
        assertThat(ProductPackParser.parse("Dunnes Stores Irish Carrots 1.5Kg", PackUnit.G))
                .contains(new ProductPackParser.ParsedPack(new BigDecimal("1500"), PackUnit.G, "1500 g"));
        assertThat(ProductPackParser.parse("Tesco Fresh Milk 2 Litre", PackUnit.ML))
                .contains(new ProductPackParser.ParsedPack(new BigDecimal("2000"), PackUnit.ML, "2 litres"));
        assertThat(ProductPackParser.parse("Chopped Tomatoes 4 x 400g", PackUnit.G))
                .contains(new ProductPackParser.ParsedPack(new BigDecimal("1600"), PackUnit.G, "4 x 400 g"));
        assertThat(ProductPackParser.parse("Tesco Free Range Eggs Box Of 12", PackUnit.EACH))
                .contains(new ProductPackParser.ParsedPack(new BigDecimal("12"), PackUnit.EACH, "Box of 12"));
        assertThat(ProductPackParser.parse("Fresh Aubergine Loose", PackUnit.EACH))
                .contains(new ProductPackParser.ParsedPack(null, null, "Loose, sold by weight"));

        // G <-> ML cross-unit and >5000 catering packs are strictly rejected
        assertThat(ProductPackParser.parse("Tesco Fresh Milk 1Ltr", PackUnit.G)).isEmpty();
        assertThat(ProductPackParser.parse("Hellmann's Vegan Mayo 270g", PackUnit.ML)).isEmpty();
        assertThat(ProductPackParser.parse("Catering Flour 10kg", PackUnit.G)).isEmpty();
    }

    @Test
    void matchesSynonymsReturnsFullRankedListByRecipeQuantityAndCachesLlmDecisions(@TempDir Path tempDir) throws Exception {
        Path sqliteFile = tempDir.resolve("test-catalog.sqlite");
        QueryEmbedder mockEmbedder = RagProductMatcherTest::conceptVector;

        try (Connection conn = DriverManager.getConnection("jdbc:sqlite:" + sqliteFile);
             Statement st = conn.createStatement()) {
            st.execute("""
                    CREATE TABLE retailer_products (
                      retailer_code TEXT NOT NULL,
                      product_url   TEXT NOT NULL,
                      title         TEXT NOT NULL,
                      category      TEXT,
                      updated_at    TEXT NOT NULL,
                      embedding     BLOB,
                      PRIMARY KEY (retailer_code, product_url)
                    )
                    """);
            String ins = "INSERT INTO retailer_products VALUES (?, ?, ?, ?, '2026-12-12T00:00:00Z', ?)";
            try (PreparedStatement ps = conn.prepareStatement(ins)) {
                insertRow(ps, "https://www.dunnesstoresgrocery.com/product/real-mayo-400g-id-1",
                        "Hellmann's Real Mayonnaise 400g", "Mayonnaise", mockEmbedder);
                insertRow(ps, "https://www.dunnesstoresgrocery.com/product/plant-mayo-400g-id-2",
                        "Hellmann's 100% Plant Based Mayo 400g", "Mayonnaise", mockEmbedder);
                insertRow(ps, "https://www.dunnesstoresgrocery.com/product/vegan-garlic-mayo-270g-id-3",
                        "Hellmann's Vegan Garlic Mayo 270g", "Mayonnaise", mockEmbedder);
                insertRow(ps, "https://www.dunnesstoresgrocery.com/product/almond-clusters-34g-id-4",
                        "Super Nature Almond Clusters 34g", "Snacks", mockEmbedder);
                insertRow(ps, "https://www.dunnesstoresgrocery.com/product/ground-almonds-100g-id-5",
                        "Dunnes Stores Baking at Home Ground Almonds 100g", "Baking", mockEmbedder);
                insertRow(ps, "https://www.dunnesstoresgrocery.com/product/ground-almonds-200g-id-6",
                        "Dunnes Stores My Family Favourites Ground Almonds 200g", "Baking", mockEmbedder);
                insertRow(ps, "https://www.dunnesstoresgrocery.com/product/ground-almonds-500g-id-7",
                        "Dunnes Stores Baking Ground Almonds 500g", "Baking", mockEmbedder);
            }
        }

        SqliteRetailerCatalog sqliteCatalog = new SqliteRetailerCatalog(sqliteFile, MAPPER);
        AtomicInteger llmCalls = new AtomicInteger();

        RagCulinarySelector mockSelector = (ing, candidates) -> {
            llmCalls.incrementAndGet();
            if ("plant-based-mayonnaise".equals(ing.code())) {
                List<Integer> valid = candidates.stream()
                        .filter(c -> c.product().title().contains("Plant Based Mayo"))
                        .map(RagProductMatcher.RetrievedCandidate::index)
                        .toList();
                return new SqliteRetailerCatalog.CachedDecision(valid, "Plain plant-based mayo matches.");
            }
            List<Integer> valid = candidates.stream()
                    .filter(c -> c.product().title().contains("Ground Almonds"))
                    .map(RagProductMatcher.RetrievedCandidate::index)
                    .toList();
            return new SqliteRetailerCatalog.CachedDecision(valid, "All plain ground almond packs match.");
        };

        RagProductMatcher matcher = new RagProductMatcher(sqliteCatalog, mockEmbedder, mockSelector);
        CatalogLibrary catalog = new CatalogLibrary(List.of(PLANT_MAYO, GROUND_ALMONDS), List.of(DUNNES), List.of());
        ProductMatchesService service = new ProductMatchesService(catalog, Optional.of(matcher));

        // 1. Recipe asks for 60g plant-based mayo AND 250g ground almonds
        ProductMatchesResponse first = service.matches(new ProductMatchesRequest(List.of(
                new ProductMatchesRequest.Item("k1", "plant-based-mayonnaise", new BigDecimal("60"), "G"),
                new ProductMatchesRequest.Item("k2", "almonds-ground", new BigDecimal("250"), "G")), "dunnes"));

        assertThat(llmCalls.get()).isEqualTo(2);
        assertThat(first.items().get(0).products())
                .extracting(ProductMatchesResponse.ProductMatch::name)
                .containsExactly("Hellmann's 100% Plant Based Mayo 400g");

        // For 250g requestedQuantity: 200g is biggest pack <= 250g (ranked #1, 2 packs), then 100g (3 packs), then 500g (1 pack)
        assertThat(first.items().get(1).products())
                .extracting(ProductMatchesResponse.ProductMatch::packLabel)
                .containsExactly("200 g", "100 g", "500 g");
        assertThat(first.items().get(1).products())
                .extracting(ProductMatchesResponse.ProductMatch::packsNeeded)
                .containsExactly(2L, 3L, 1L);

        // 2. Second request for 25g ground almonds hits rag_cache (0 extra LLM calls) and orders [100g, 200g, 500g]!
        ProductMatchesResponse second = service.matches(new ProductMatchesRequest(List.of(
                new ProductMatchesRequest.Item("k2", "almonds-ground", new BigDecimal("25"), "G")), "dunnes"));
        assertThat(llmCalls.get()).isEqualTo(2);
        assertThat(second.items().get(0).products())
                .extracting(ProductMatchesResponse.ProductMatch::packLabel)
                .containsExactly("100 g", "200 g", "500 g");
    }

    @Test
    void localOnnxEmbedderRetrievesRealProductsFromCrawledSqliteWhenPresent() {
        Path modelDir = Path.of("../crawler/.cache/models/Xenova/bge-small-en-v1.5");
        Path sqlitePath = Path.of("../crawler/data/retailer-catalog.sqlite");
        Assumptions.assumeTrue(Files.exists(modelDir.resolve("onnx/model.onnx")) && Files.exists(sqlitePath));

        try (OnnxQueryEmbedder embedder = new OnnxQueryEmbedder(modelDir, MAPPER)) {
            SqliteRetailerCatalog sqliteCatalog = new SqliteRetailerCatalog(sqlitePath, MAPPER);
            RagProductMatcher matcher = new RagProductMatcher(
                    sqliteCatalog,
                    embedder,
                    (ing, cands) -> new SqliteRetailerCatalog.CachedDecision(List.of(), "test"));

            float[] vec = embedder.embedIngredient(GROUND_ALMONDS);
            assertThat(vec).hasSize(384);

            List<RagProductMatcher.RetrievedCandidate> dunnesTop = matcher.retrieveTopCandidates(
                    sqliteCatalog.productsForRetailer("dunnes"),
                    PackUnit.G,
                    vec,
                    List.of("almond", "ground"));
            assertThat(dunnesTop)
                    .extracting(c -> c.product().title())
                    .anyMatch(title -> title.contains("Ground Almonds"));

            float[] mayoVec = embedder.embedIngredient(PLANT_MAYO);
            List<RagProductMatcher.RetrievedCandidate> mayoTop = matcher.retrieveTopCandidates(
                    sqliteCatalog.productsForRetailer("dunnes"),
                    PackUnit.G,
                    mayoVec,
                    List.of("plant", "based", "mayonnaise"));
            assertThat(mayoTop)
                    .extracting(c -> c.product().title())
                    .anyMatch(title -> title.contains("Plant Based Mayo"));
        }
    }

    private static void insertRow(
            PreparedStatement ps, String url, String title, String category, QueryEmbedder embedder) throws Exception {
        ps.setString(1, "dunnes");
        ps.setString(2, url);
        ps.setString(3, title);
        ps.setString(4, category);
        ps.setBytes(5, SqliteRetailerCatalog.encodeLittleEndianFloats(embedder.embed(title)));
        ps.executeUpdate();
    }

    private static float[] conceptVector(String raw) {
        String t = raw.toLowerCase(Locale.ROOT);
        float[] v = new float[] {
                (t.contains("mayo") || t.contains("mayonnaise")) ? 1f : 0f,
                (t.contains("vegan") || t.contains("plant")) ? 1f : 0f,
                t.contains("garlic") ? 0.8f : 0f,
                t.contains("almond") ? 1f : 0f,
                t.contains("ground") ? 0.9f : 0f,
                t.contains("cluster") ? 0.9f : 0f
        };
        double norm = 0;
        for (float x : v) norm += x * x;
        if (norm > 0) {
            float inv = (float) (1.0 / Math.sqrt(norm));
            for (int i = 0; i < v.length; i++) v[i] *= inv;
        }
        return v;
    }
}
