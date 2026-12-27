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
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class RagProductMatcherTest {
    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final Retailer ASIA_MARKET =
            new Retailer("asia-market", "Asia Market", "https://www.asiamarket.ie");
    private static final Retailer DUNNES =
            new Retailer("dunnes", "Dunnes Stores", "https://www.dunnesstoresgrocery.com");
    private static final Retailer TESCO =
            new Retailer("tesco", "Tesco", "https://www.tesco.ie");

    private static final Ingredient WHITE_MISO =
            new Ingredient("white-miso-paste", "White miso paste", null, PackUnit.G, true, true);
    private static final Ingredient BEEF_MINCE =
            new Ingredient("beef-mince-raw", "Beef mince", "raw", PackUnit.G, false, false);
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
    void boostsRegionalSynonymsLikeScallionAndSpringOnionInGramRetrieval() {
        float[] equalVector = { 1f, 0f };
        List<SqliteRetailerCatalog.EmbeddedProduct> products = List.of(
                new SqliteRetailerCatalog.EmbeddedProduct(
                        "tesco", "https://www.tesco.ie/products/unrelated-onions",
                        "Tesco Brown Onions 1kg", "Fresh Food", java.time.LocalDate.of(2026, 12, 11), equalVector),
                new SqliteRetailerCatalog.EmbeddedProduct(
                        "tesco", "https://www.tesco.ie/products/spring-onions",
                        "Tesco Large Spring Onions Bunched 130G", "Fresh Food", java.time.LocalDate.of(2026, 12, 11), equalVector));

        List<List<String>> synonyms = RagProductMatchingConfiguration.loadSynonymGroups(
                new org.springframework.core.io.DefaultResourceLoader(), MAPPER, "classpath:catalog/synonyms.json");
        assertThat(synonyms).isNotEmpty();

        RagProductMatcher matcher = new RagProductMatcher(
                null,
                ingredient -> equalVector,
                input -> new SqliteRetailerCatalog.BasketDecision(null, List.of()),
                RagCulinarySelector.DEFAULT_SHOPPER_PREFERENCE,
                1,
                synonyms);

        List<RagProductMatcher.RetrievedCandidate> top = matcher.retrieveTopCandidates(
                products, PackUnit.G, equalVector, List.of("scallion"));

        assertThat(top).hasSize(1);
        assertThat(top.getFirst().product().title()).isEqualTo("Tesco Large Spring Onions Bunched 130G");
        assertThat(top.getFirst().pack()).isEqualTo(
                new ProductPackParser.ParsedPack(new BigDecimal("130"), PackUnit.G, "130 g"));

        Path realSqlite = Path.of("../crawler/data/retailer-catalog.sqlite");
        Path realModel = Path.of("../crawler/.cache/models/Xenova/bge-small-en-v1.5");
        if (Files.exists(realSqlite) && Files.exists(realModel)) {
            SqliteRetailerCatalog realCat = new SqliteRetailerCatalog(realSqlite, MAPPER);
            try (OnnxQueryEmbedder emb = new OnnxQueryEmbedder(realModel, MAPPER)) {
                Ingredient sc = new Ingredient("scallion-fresh", "Scallions", "fresh", PackUnit.G, true, true);
                float[] qv = emb.embedIngredient(sc);
                RagProductMatcher realMatcher = new RagProductMatcher(
                        realCat, emb, p -> new SqliteRetailerCatalog.BasketDecision(null, List.of()),
                        RagCulinarySelector.DEFAULT_SHOPPER_PREFERENCE, 15, synonyms);
                List<RagProductMatcher.RetrievedCandidate> tescoTop = realMatcher.retrieveTopCandidates(
                        realCat.productsForRetailer("tesco"), PackUnit.G, qv, List.of("scallion"));
                assertThat(tescoTop)
                        .extracting(c -> c.product().title())
                        .contains("Tesco Large Spring Onions Bunched 130G");
            }
        }
    }

    @Test
    void matchesWholeBasketInSingleLlmCallHonoringPreferencesPackFitAndSqliteCache(@TempDir Path tempDir) throws Exception {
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
                // Asian specialty: Miso across Asia Market + Tesco
                insertRow(ps, "asia-market", "https://www.asiamarket.ie/hikari-white-miso-300g",
                        "Hikari Organic White Miso Paste 300g", "Asian Pantry", mockEmbedder);
                insertRow(ps, "tesco", "https://www.tesco.ie/products/itsu-miso-paste-100g",
                        "Itsu White Miso Paste 100g", "World Foods", mockEmbedder);

                // Everyday meat: Dunnes Simply Better 400g vs regular Dunnes 400g/800g vs Tesco 400g (needed: 500g)
                insertRow(ps, "dunnes", "https://www.dunnesstoresgrocery.com/product/simply-better-beef-mince-400g-id-1",
                        "Dunnes Stores Simply Better Irish Angus Beef Mince 400g", "Meat", mockEmbedder);
                insertRow(ps, "dunnes", "https://www.dunnesstoresgrocery.com/product/dunnes-beef-mince-400g-id-2",
                        "Dunnes Stores Irish Beef Mince 400g", "Meat", mockEmbedder);
                insertRow(ps, "dunnes", "https://www.dunnesstoresgrocery.com/product/dunnes-beef-mince-800g-id-3",
                        "Dunnes Stores Irish Beef Mince 800g", "Meat", mockEmbedder);
                insertRow(ps, "tesco", "https://www.tesco.ie/products/tesco-irish-beef-mince-400g",
                        "Tesco Irish Beef Mince 400g", "Meat", mockEmbedder);

                // Synonym + false-positive filter: Plant-based mayo
                insertRow(ps, "dunnes", "https://www.dunnesstoresgrocery.com/product/real-mayo-400g-id-4",
                        "Hellmann's Real Mayonnaise 400g", "Mayonnaise", mockEmbedder);
                insertRow(ps, "dunnes", "https://www.dunnesstoresgrocery.com/product/plant-mayo-270g-id-5",
                        "Hellmann's 100% Plant Based Mayo 270g", "Mayonnaise", mockEmbedder);
                insertRow(ps, "dunnes", "https://www.dunnesstoresgrocery.com/product/vegan-garlic-mayo-270g-id-6",
                        "Hellmann's Vegan Garlic Mayo 270g", "Mayonnaise", mockEmbedder);
            }
        }

        SqliteRetailerCatalog sqliteCatalog = new SqliteRetailerCatalog(sqliteFile, MAPPER);
        AtomicInteger llmCalls = new AtomicInteger();
        AtomicReference<RagCulinarySelector.BasketPromptInput> capturedPrompt = new AtomicReference<>();

        RagCulinarySelector mockAssistant = prompt -> {
            llmCalls.incrementAndGet();
            capturedPrompt.set(prompt);

            var decisions = prompt.items().stream().map(item -> {
                if ("white-miso-paste".equals(item.ingredient().code())) {
                    String asiaId = findId(item, "asia-market", "Hikari Organic White Miso");
                    String tescoId = findId(item, "tesco", "Itsu White Miso");
                    return new SqliteRetailerCatalog.ItemDecision(
                            item.key(), asiaId, List.of(tescoId), "Asia Market prioritized for white miso paste.");
                }
                if ("beef-mince-raw".equals(item.ingredient().code())) {
                    String sb400 = findId(item, "dunnes", "Simply Better Irish Angus Beef Mince 400g");
                    String reg400 = findId(item, "dunnes", "Dunnes Stores Irish Beef Mince 400g");
                    String tesco400 = findId(item, "tesco", "Tesco Irish Beef Mince 400g");
                    String reg800 = findId(item, "dunnes", "Dunnes Stores Irish Beef Mince 800g");
                    return new SqliteRetailerCatalog.ItemDecision(
                            item.key(),
                            sb400,
                            List.of(reg400, tesco400, reg800),
                            "Dunnes Simply Better 400g is biggest pack <= 500g.");
                }
                String plantMayo = findId(item, "dunnes", "100% Plant Based Mayo");
                return new SqliteRetailerCatalog.ItemDecision(
                        item.key(), plantMayo, List.of(), "Plain vegan mayo synonym at Dunnes.");
            }).toList();

            return new SqliteRetailerCatalog.BasketDecision(
                    "Asia Market selected for miso; Dunnes Simply Better & Dunnes selected for everyday items.",
                    decisions);
        };

        RagProductMatcher matcher = new RagProductMatcher(sqliteCatalog, mockEmbedder, mockAssistant);
        CatalogLibrary catalog = new CatalogLibrary(
                List.of(WHITE_MISO, BEEF_MINCE, PLANT_MAYO),
                List.of(DUNNES, TESCO, ASIA_MARKET));
        ProductMatchesService service = new ProductMatchesService(catalog, Optional.of(matcher));

        var recipeCtx = new ProductMatchesRequest.RecipeContext(
                "miso-burger", "Miso glaze burger", "japanese", 2, null);
        var request = new ProductMatchesRequest(
                List.of(
                        new ProductMatchesRequest.Item("k-miso", "white-miso-paste", new BigDecimal("60"), "G", "for glaze"),
                        new ProductMatchesRequest.Item("k-beef", "beef-mince-raw", new BigDecimal("500"), "G", "for patties"),
                        new ProductMatchesRequest.Item("k-mayo", "plant-based-mayonnaise", new BigDecimal("60"), "G", null)),
                null,
                recipeCtx,
                null);

        ProductMatchesResponse first = service.matches(request);

        // Exactly 1 LLM call for the entire 3-ingredient × 3-store basket!
        assertThat(llmCalls.get()).isEqualTo(1);
        assertThat(capturedPrompt.get().recipe()).isEqualTo(recipeCtx);
        assertThat(capturedPrompt.get().shopperPreference())
                .contains("Asia Market")
                .contains("Dunnes Stores Simply Better")
                .contains("packQty <= neededQuantity");

        // Verify pre-computed pack/leftover math passed to LLM for 500g beef mince
        RagCulinarySelector.BasketItemInput beefPromptItem = capturedPrompt.get().items().get(1);
        assertThat(beefPromptItem.note()).isEqualTo("for patties");
        RagCulinarySelector.BasketCandidate sbCand = beefPromptItem.candidates().stream()
                .filter(c -> c.product().title().contains("Simply Better"))
                .findFirst()
                .orElseThrow();
        assertThat(sbCand.fitsUnderNeeded()).isTrue();
        assertThat(sbCand.packsNeeded()).isEqualTo(2L);
        assertThat(sbCand.leftoverQuantity()).isEqualByComparingTo("300");

        RagCulinarySelector.BasketCandidate big800Cand = beefPromptItem.candidates().stream()
                .filter(c -> c.product().title().contains("800g"))
                .findFirst()
                .orElseThrow();
        assertThat(big800Cand.fitsUnderNeeded()).isFalse();
        assertThat(big800Cand.packsNeeded()).isEqualTo(1L);
        assertThat(big800Cand.leftoverQuantity()).isEqualByComparingTo("300");

        // Verify response preserves exact LLM Shopping Assistant ranking and recommended flags
        assertThat(first.assistantNote()).contains("Asia Market selected for miso");

        ProductMatchesResponse.IngredientMatches misoMatches = first.items().get(0);
        assertThat(misoMatches.assistantReason()).isEqualTo("Asia Market prioritized for white miso paste.");
        assertThat(misoMatches.products()).extracting(ProductMatchesResponse.ProductMatch::retailerCode)
                .containsExactly("asia-market", "tesco");
        assertThat(misoMatches.products()).extracting(ProductMatchesResponse.ProductMatch::recommended)
                .containsExactly(true, false);

        ProductMatchesResponse.IngredientMatches beefMatches = first.items().get(1);
        assertThat(beefMatches.products()).extracting(ProductMatchesResponse.ProductMatch::name)
                .containsExactly(
                        "Dunnes Stores Simply Better Irish Angus Beef Mince 400g",
                        "Dunnes Stores Irish Beef Mince 400g",
                        "Tesco Irish Beef Mince 400g",
                        "Dunnes Stores Irish Beef Mince 800g");
        assertThat(beefMatches.products()).extracting(ProductMatchesResponse.ProductMatch::recommended)
                .containsExactly(true, false, false, false);
        assertThat(beefMatches.products().getFirst().packsNeeded()).isEqualTo(2L);

        ProductMatchesResponse.IngredientMatches mayoMatches = first.items().get(2);
        assertThat(mayoMatches.products()).extracting(ProductMatchesResponse.ProductMatch::name)
                .containsExactly("Hellmann's 100% Plant Based Mayo 270g");
        assertThat(mayoMatches.products().getFirst().recommended()).isTrue();

        // Repeat request against a brand-new SqliteRetailerCatalog instance -> hits SQLite rag_basket_cache (0 LLM calls)
        SqliteRetailerCatalog reloadedSqlite = new SqliteRetailerCatalog(sqliteFile, MAPPER);
        ProductMatchesService reloadedService = new ProductMatchesService(
                catalog,
                Optional.of(new RagProductMatcher(reloadedSqlite, mockEmbedder, mockAssistant)));
        ProductMatchesResponse cached = reloadedService.matches(request);
        assertThat(llmCalls.get()).isEqualTo(1);
        assertThat(cached).isEqualTo(first);
    }

    @Test
    void chatCompletionsSelectorSanitizesUnknownAndDuplicateCandidateIds() {
        RestClient.Builder builder = RestClient.builder().baseUrl("https://api.deepseek.com");
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        server.expect(requestTo("https://api.deepseek.com/chat/completions"))
                .andRespond(withSuccess("""
                        {
                          "choices": [{
                            "message": {
                              "content": "{\\"assistantNote\\":\\"Picked Dunnes\\",\\"items\\":[{\\"key\\":\\"k1\\",\\"recommendedId\\":\\"c1\\",\\"alternativeIds\\":[\\"c1\\",\\"c99\\",\\"c0\\"],\\"reason\\":\\"Simply Better first.\\"}]}"
                            }
                          }]
                        }
                        """, MediaType.APPLICATION_JSON));

        ChatCompletionsCulinarySelector selector =
                new ChatCompletionsCulinarySelector(builder.build(), MAPPER, "deepseek-chat");

        var c0 = new RagCulinarySelector.BasketCandidate(
                "c0",
                DUNNES,
                new SqliteRetailerCatalog.EmbeddedProduct("dunnes", "https://www.dunnesstoresgrocery.com/p0", "Dunnes Mayo 400g", "Sauces", java.time.LocalDate.now(), new float[]{1f}),
                new ProductPackParser.ParsedPack(new BigDecimal("400"), PackUnit.G, "400 g"),
                1L, false, new BigDecimal("340"), 0.9);
        var c1 = new RagCulinarySelector.BasketCandidate(
                "c1",
                DUNNES,
                new SqliteRetailerCatalog.EmbeddedProduct("dunnes", "https://www.dunnesstoresgrocery.com/p1", "Dunnes Simply Better Mayo 250g", "Sauces", java.time.LocalDate.now(), new float[]{1f}),
                new ProductPackParser.ParsedPack(new BigDecimal("250"), PackUnit.G, "250 g"),
                1L, false, new BigDecimal("190"), 0.92);

        SqliteRetailerCatalog.BasketDecision decision = selector.selectForBasket(new RagCulinarySelector.BasketPromptInput(
                null,
                RagCulinarySelector.DEFAULT_SHOPPER_PREFERENCE,
                List.of(new RagCulinarySelector.BasketItemInput(
                        "k1", PLANT_MAYO, new BigDecimal("60"), PackUnit.G, null, List.of(c0, c1)))));

        server.verify();
        assertThat(decision.assistantNote()).isEqualTo("Picked Dunnes");
        assertThat(decision.items()).singleElement().satisfies(item -> {
            assertThat(item.recommendedId()).isEqualTo("c1");
            assertThat(item.alternativeIds()).containsExactly("c0");
            assertThat(item.reason()).isEqualTo("Simply Better first.");
        });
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
                    prompt -> new SqliteRetailerCatalog.BasketDecision(null, List.of()));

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

    private static String findId(RagCulinarySelector.BasketItemInput item, String store, String titleFragment) {
        return item.candidates().stream()
                .filter(c -> c.retailer().code().equals(store) && c.product().title().contains(titleFragment))
                .map(RagCulinarySelector.BasketCandidate::id)
                .findFirst()
                .orElseThrow();
    }

    private static void insertRow(
            PreparedStatement ps,
            String retailerCode,
            String url,
            String title,
            String category,
            QueryEmbedder embedder) throws Exception {
        ps.setString(1, retailerCode);
        ps.setString(2, url);
        ps.setString(3, title);
        ps.setString(4, category);
        ps.setBytes(5, SqliteRetailerCatalog.encodeLittleEndianFloats(embedder.embed(title)));
        ps.executeUpdate();
    }

    private static float[] conceptVector(String raw) {
        String t = raw.toLowerCase(Locale.ROOT);
        float[] v = new float[] {
                t.contains("miso") ? 1f : 0f,
                (t.contains("beef") || t.contains("mince")) ? 1f : 0f,
                (t.contains("mayo") || t.contains("mayonnaise")) ? 1f : 0f,
                (t.contains("vegan") || t.contains("plant")) ? 1f : 0f,
                t.contains("garlic") ? 0.8f : 0f,
                t.contains("almond") ? 1f : 0f,
                t.contains("ground") ? 0.9f : 0f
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
