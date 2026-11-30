package ie.mealplanner.suggestions.live;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import ie.mealplanner.catalog.Ingredient;
import ie.mealplanner.catalog.PackUnit;
import ie.mealplanner.preferences.*;
import java.io.IOException;
import java.net.SocketTimeoutException;
import java.net.http.HttpConnectTimeoutException;
import java.net.http.HttpTimeoutException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeoutException;
import java.util.function.Consumer;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.mock.http.client.MockClientHttpRequest;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;
import static ie.mealplanner.suggestions.live.GenerationFailure.Category.*;
import static org.assertj.core.api.Assertions.*;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;

class ResponsesRecipeClientTest {
    private final ObjectMapper mapper = new ObjectMapper();
    private MockRestServiceServer server;
    private ResponsesRecipeClient client;
    private final PreferenceRequest preferences = new PreferenceRequest(Cuisine.IRISH, MealType.DINNER, 2, 30,
            Diet.VEGAN, List.of("milk-whole"), null);
    private final List<Ingredient> catalog = List.of(
            new Ingredient("potato-fresh", "Potatoes", "fresh", PackUnit.G, true, true),
            new Ingredient("salt", "Salt", null, PackUnit.G, true, true));

    @BeforeEach void setup() {
        var builder = RestClient.builder().baseUrl("https://provider.invalid/v1").defaultHeader("Authorization", "Bearer test-only");
        server = MockRestServiceServer.bindTo(builder).build();
        client = new ResponsesRecipeClient(builder.build(), mapper, "test-model");
    }

    private ObjectNode batch() throws Exception {
        return (ObjectNode) mapper.readTree("""
                {"recipes":[
                  {"name":"Potato soup","description":"A potato soup.","cuisine":"irish","mealType":"dinner",
                   "servings":2,"cookingTimeMinutes":30,"ingredients":[
                     {"code":"potato-fresh","quantity":400,"unit":"G"},
                     {"code":"salt","quantity":4,"unit":"G"}
                   ],
                   "steps":[{"number":1,"instruction":"Simmer potatoes in salted water until tender."}]},
                  {"name":"Potato mash","description":"Simple mash.","cuisine":"irish","mealType":"dinner",
                   "servings":2,"cookingTimeMinutes":25,"ingredients":[{"code":"potato-fresh","quantity":500,"unit":"G"}],
                   "steps":[{"number":1,"instruction":"Boil potatoes until tender and mash."}]},
                  {"name":"Potato cakes","description":"Simple cakes.","cuisine":"irish","mealType":"dinner",
                   "servings":2,"cookingTimeMinutes":30,"ingredients":[{"code":"potato-fresh","quantity":450,"unit":"G"}],
                   "steps":[{"number":1,"instruction":"Cook potatoes, mash and brown in a nonstick pan."}]}
                ]}
                """);
    }

    private String envelope(String text) throws Exception {
        return mapper.writeValueAsString(Map.of("status", "completed", "output", List.of(
                Map.of("type", "reasoning", "summary", List.of()),
                Map.of("type", "message", "status", "completed", "content", List.of(
                        Map.of("type", "output_text", "text", text))))));
    }

    private void respond(String response) {
        server.expect(requestTo("https://provider.invalid/v1/responses"))
                .andRespond(withSuccess(response, MediaType.APPLICATION_JSON));
    }

    @Test void sendsStructuredPreferencesAndResolvesCatalogMetadataIncludingNullForms() throws Exception {
        server.expect(requestTo("https://provider.invalid/v1/responses"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(header("Authorization", "Bearer test-only"))
                .andExpect(content().contentType(MediaType.APPLICATION_JSON))
                .andExpect(request -> {
                    var body = mapper.readTree(((MockClientHttpRequest) request).getBodyAsString());
                    assertThat(body.path("model").asText()).isEqualTo("test-model");
                    assertThat(body.path("store").asBoolean()).isFalse();
                    assertThat(body.path("max_output_tokens").asInt()).isEqualTo(6000);
                    assertThat(body.at("/text/format/type").asText()).isEqualTo("json_schema");
                    assertThat(body.at("/text/format/strict").asBoolean()).isTrue();
                    assertThat(body.at("/text/format/schema/additionalProperties").asBoolean()).isFalse();
                    JsonNode context = mapper.readTree(body.path("input").asText());
                    assertThat(context.at("/preferences/cuisine").asText()).isEqualTo("irish");
                    assertThat(context.at("/preferences/diet").asText()).isEqualTo("vegan");
                    assertThat(context.at("/preferences/mealType").asText()).isEqualTo("dinner");
                    assertThat(context.at("/preferences/servings").asInt()).isEqualTo(2);
                    assertThat(context.at("/preferences/maxCookingTimeMinutes").asInt()).isEqualTo(30);
                    assertThat(context.path("preferences").has("retailerCode")).isFalse();
                    assertThat(context.at("/preferences/excludedIngredientCodes/0").asText()).isEqualTo("milk-whole");
                    assertThat(context.at("/ingredients/0/code").asText()).isEqualTo("potato-fresh");
                    assertThat(context.at("/ingredients/0/unit").asText()).isEqualTo("G");
                    assertThat(context.at("/ingredients/1/code").asText()).isEqualTo("salt");
                    assertThat(context.at("/ingredients/1/form").isNull()).isTrue();
                    assertThat(body.toString()).doesNotContain("product_url", "packLabel", "test-only");
                }).andRespond(withSuccess(envelope(batch().toString()), MediaType.APPLICATION_JSON));
        var result = client.generate(preferences, catalog);
        assertThat(result.generationMode()).isEqualTo("live");
        assertThat(result.recipes()).hasSize(3);
        assertThat(result.recipes()).extracting(r -> r.code()).doesNotHaveDuplicates().allMatch(code -> code.startsWith("live-"));
        assertThat(result.recipes().getFirst().ingredients().getFirst().name()).isEqualTo("Potatoes");
        assertThat(result.recipes().getFirst().ingredients().getFirst().form()).isEqualTo("fresh");
        assertThat(result.recipes().getFirst().ingredients().get(1).form()).isNull();
        assertThat(result.recipes().getFirst().dietLabels()).containsExactly("vegetarian", "vegan");
        server.verify();
    }

    @Test void expandedCuisinesAndDishNamesReachTheProviderAndPassOutputValidation() throws Exception {
        var output = batch();
        output.withArray("recipes").forEach(r -> ((ObjectNode) r).put("cuisine", "japanese"));
        server.expect(requestTo("https://provider.invalid/v1/responses"))
                .andExpect(request -> {
                    var body = mapper.readTree(((MockClientHttpRequest) request).getBodyAsString());
                    JsonNode context = mapper.readTree(body.path("input").asText());
                    assertThat(context.at("/preferences/dishName").asText()).isEqualTo("potato soup");
                    assertThat(context.at("/preferences/cuisine").asText()).isEqualTo("japanese");
                    assertThat(body.at("/text/format/schema/properties/recipes/items/properties/cuisine/enum").toString()).contains("japanese", "thai", "italian");
                }).andRespond(withSuccess(envelope(output.toString()), MediaType.APPLICATION_JSON));
        var result = client.generate(new PreferenceRequest(Cuisine.JAPANESE, MealType.DINNER, 2, 120,
                Diet.VEGAN, List.of(), null, "potato soup"), catalog);
        assertThat(result.recipes()).hasSize(3).allSatisfy(r -> assertThat(r.cuisine()).isEqualTo("japanese"));
        server.verify();
    }

    static Stream<Consumer<ObjectNode>> invalidRecipes() {
        return Stream.of(
                r -> r.put("cuisine", "american"), r -> r.put("cuisine", "any"), r -> r.put("mealType", "lunch"),
                r -> r.put("servings", 4), r -> r.put("servings", 2.5), r -> r.put("servings", "2"),
                r -> r.put("cookingTimeMinutes", 45), r -> r.put("name", "  "), r -> r.remove("description"),
                r -> r.put("retailerUrl", "https://invalid.example"), r -> r.putNull("ingredients"),
                r -> ingredient(r).put("code", "invented"), r -> ingredient(r).put("quantity", 0),
                r -> ingredient(r).put("quantity", -1), r -> ingredient(r).put("quantity", 100001),
                r -> ingredient(r).put("unit", "ML"), r -> ingredient(r).put("unit", "CUPS"),
                r -> ((ObjectNode) r.at("/steps/0")).put("number", 2),
                r -> ((ObjectNode) r.at("/steps/0")).put("instruction", ""),
                r -> ((ArrayNode) r.get("ingredients")).add(ingredient(r).deepCopy()),
                r -> r.set("steps", new ObjectMapper().createArrayNode()));
    }

    private static ObjectNode ingredient(ObjectNode recipe) { return (ObjectNode) recipe.at("/ingredients/0"); }

    @ParameterizedTest @MethodSource("invalidRecipes")
    void rejectsIncompatibleAndMalformedRecipes(Consumer<ObjectNode> mutation) throws Exception {
        ObjectNode batch = batch();
        mutation.accept((ObjectNode) batch.at("/recipes/0"));
        respond(envelope(batch.toString()));
        fails(INVALID_OUTPUT, preferences, catalog);
        server.verify();
    }

    @Test void rejectsWrongCount() throws Exception {
        ObjectNode batch = batch();
        ((ArrayNode) batch.get("recipes")).remove(0);
        respond(envelope(batch.toString()));
        fails(INVALID_OUTPUT, preferences, catalog);
    }

    @Test void rejectsDuplicateNames() throws Exception {
        ObjectNode batch = batch();
        ((ObjectNode) batch.at("/recipes/1")).put("name", " POTATO SOUP ");
        respond(envelope(batch.toString()));
        fails(INVALID_OUTPUT, preferences, catalog);
    }

    @Test void independentlyEnforcesExclusions() throws Exception {
        respond(envelope(batch().toString()));
        fails(INVALID_OUTPUT, new PreferenceRequest(Cuisine.IRISH, MealType.DINNER, 2, 30,
                Diet.NONE, List.of("potato-fresh"), null), catalog);
    }

    @Test void independentlyEnforcesDietRatherThanTrustingPrompt() throws Exception {
        var batch = batch();
        ingredient((ObjectNode) batch.at("/recipes/0")).put("code", "chicken-breast-raw");
        var expanded = new ArrayList<>(catalog);
        expanded.add(new Ingredient("chicken-breast-raw", "Chicken", "raw", PackUnit.G, false, false));
        respond(envelope(batch.toString()));
        fails(INVALID_OUTPUT, preferences, expanded);
    }

    @Test void anyCuisineAcceptsSupportedCuisine() throws Exception {
        respond(envelope(batch().toString()));
        assertThat(client.generate(new PreferenceRequest(Cuisine.ANY, MealType.DINNER, 2, 30, Diet.VEGAN,
                List.of(), null), catalog).recipes()).hasSize(3);
    }

    @Test void rejectsFractionalEggCounts() throws Exception {
        var batch = batch();
        ingredient((ObjectNode) batch.at("/recipes/0")).put("code", "egg-whole").put("unit", "EACH").put("quantity", 1.5);
        var expanded = new ArrayList<>(catalog);
        expanded.add(new Ingredient("egg-whole", "Eggs", "whole", PackUnit.EACH, true, false));
        respond(envelope(batch.toString()));
        fails(INVALID_OUTPUT, new PreferenceRequest(Cuisine.IRISH, MealType.DINNER, 2, 30, Diet.NONE, List.of(), null), expanded);
    }

    static Stream<String> invalidPayloads() {
        return Stream.of("not json", "{}", "null", "{\"recipes\":[]}", "{} {}", "{\"recipes\":[],\"recipes\":[]}");
    }

    @ParameterizedTest @MethodSource("invalidPayloads") void rejectsMalformedOutput(String output) throws Exception {
        respond(envelope(output));
        fails(INVALID_OUTPUT, preferences, catalog);
    }

    static Stream<String> invalidEnvelopes() {
        return Stream.of("not json", "null", "{\"status\":\"completed\"}",
                "{\"status\":\"completed\",\"output\":[]}",
                "{\"status\":\"completed\",\"output\":[{\"type\":\"message\",\"status\":\"completed\",\"content\":[]}]}");
    }

    @ParameterizedTest @MethodSource("invalidEnvelopes") void rejectsMalformedEnvelope(String body) {
        respond(body);
        fails(INVALID_OUTPUT, preferences, catalog);
    }

    @Test void rejectsMultipleTextParts() throws Exception {
        ObjectNode response = (ObjectNode) mapper.readTree(envelope(batch().toString()));
        ArrayNode content = (ArrayNode) response.at("/output/1/content");
        content.add(content.get(0).deepCopy());
        respond(response.toString());
        fails(INVALID_OUTPUT, preferences, catalog);
    }

    @Test void classifiesRefusal() {
        respond("""
                {"status":"completed","output":[{"type":"message","status":"completed","content":[
                {"type":"refusal","refusal":"sensitive provider text"}]}]}
                """);
        fails(REFUSED, preferences, catalog);
    }

    @Test void classifiesIncomplete() {
        respond("{\"status\":\"incomplete\",\"incomplete_details\":{\"reason\":\"max_output_tokens\"}}");
        fails(INCOMPLETE, preferences, catalog);
    }

    @Test void classifiesFailedEnvelope() {
        respond("{\"status\":\"failed\",\"error\":{\"message\":\"sensitive provider text\"}}");
        fails(PROVIDER_FAILURE, preferences, catalog);
    }

    @Test void classifiesHttpFailureSafely() {
        server.expect(requestTo("https://provider.invalid/v1/responses"))
                .andRespond(withStatus(HttpStatus.TOO_MANY_REQUESTS).body("sensitive provider text"));
        fails(PROVIDER_FAILURE, preferences, catalog);
        server.verify();
    }

    static Stream<IOException> transportTimeouts() {
        return Stream.of(new SocketTimeoutException("sensitive provider text"),
                new HttpTimeoutException("sensitive provider text"),
                new HttpConnectTimeoutException("sensitive provider text"),
                new IOException("sensitive wrapper", new TimeoutException("sensitive provider text")));
    }

    @ParameterizedTest @MethodSource("transportTimeouts")
    void classifiesTransportTimeoutWithoutRetry(IOException exception) {
        server.expect(requestTo("https://provider.invalid/v1/responses"))
                .andRespond(withException(exception));
        fails(TIMEOUT, preferences, catalog);
        server.verify();
    }

    @Test void otherTransportFailuresRemainProviderFailures() {
        server.expect(requestTo("https://provider.invalid/v1/responses"))
                .andRespond(withException(new IOException("sensitive provider text")));
        fails(PROVIDER_FAILURE, preferences, catalog);
        server.verify();
    }

    @Test void emptyCatalogMakesNoCall() {
        fails(INVALID_OUTPUT, preferences, List.of());
        server.verify();
    }

    private void fails(GenerationFailure.Category category, PreferenceRequest request,
            List<Ingredient> ingredients) {
        assertThatThrownBy(() -> client.generate(request, ingredients)).isInstanceOfSatisfying(GenerationFailure.class, failure -> {
            assertThat(failure.category()).isEqualTo(category);
            assertThat(failure).hasMessage("Meal generation failed").hasNoCause();
        });
    }
}
