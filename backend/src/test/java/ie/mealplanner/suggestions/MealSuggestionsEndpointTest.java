package ie.mealplanner.suggestions;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpStatus;
import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class MealSuggestionsEndpointTest {
    @Autowired TestRestTemplate http;

    @Test void explicitLiveRequestFailsWhenDisabled() {
        var response = http.postForEntity("/api/v1/meal-suggestions", Map.of(
                "cuisine", "any", "mealType", "dinner", "servings", 2, "maxCookingTimeMinutes", 30,
                "diet", "none", "excludedIngredientCodes", List.of(), "generationMode", "live"), JsonNode.class);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
        assertThat(response.getBody().get("code").asText()).isEqualTo("GENERATION_UNAVAILABLE");
    }

    private JsonNode request(String cuisine, String meal, int servings, int time, String diet, List<String> excluded) {
        var body = new LinkedHashMap<String, Object>();
        body.put("cuisine", cuisine);
        body.put("mealType", meal);
        body.put("servings", servings);
        body.put("maxCookingTimeMinutes", time);
        body.put("diet", diet);
        body.put("excludedIngredientCodes", excluded);
        return http.postForObject("/api/v1/meal-suggestions", body, JsonNode.class);
    }

    @Test void samplesReturnUnifiedRecipesWithCanonicalBaseUnits() {
        JsonNode body = request("vietnamese", "dinner", 4, 120, "none", List.of());
        assertThat(body.get("generationMode").asText()).isEqualTo("sample");
        assertThat(body.has("sampleRecipes")).isFalse();
        assertThat(body.get("recipes")).isNotEmpty();

        List<JsonNode> vietnamese = new java.util.ArrayList<>();
        body.get("recipes").forEach(vietnamese::add);
        JsonNode pho = vietnamese.stream()
                .filter(r -> "vn-chicken-pho".equals(r.get("code").asText()))
                .findFirst()
                .orElseThrow();
        assertThat(pho.get("cuisine").asText()).isEqualTo("vietnamese");
        assertThat(pho.get("mealType").asText()).isEqualTo("dinner");
        assertThat(pho.get("servings").asInt()).isEqualTo(6);
        assertThat(pho.get("cookingTimeMinutes").asInt()).isLessThanOrEqualTo(120);
        assertThat(pho.get("ingredients")).isNotEmpty();
        pho.get("ingredients").forEach(ing -> assertThat(ing.get("unit").asText()).isIn("G", "ML", "EACH"));

        var named = http.postForObject("/api/v1/meal-suggestions", Map.of(
                "cuisine", "vietnamese", "mealType", "dinner", "servings", 2, "maxCookingTimeMinutes", 120,
                "diet", "none", "excludedIngredientCodes", List.of(), "generationMode", "sample", "dishName", "pho ga"), JsonNode.class);
        assertThat(named.get("recipes")).hasSize(1);
        assertThat(named.get("recipes").get(0).get("code").asText()).isEqualTo("vn-chicken-pho");
    }

    @Test void rejectsUnknownExclusionsAndFiltersDietAndExcludedIngredients() {
        var invalid = request("any", "dinner", 2, 30, "none", List.of("not-a-catalog-code"));
        assertThat(invalid.get("code").asText()).isEqualTo("INVALID_PREFERENCES");
        JsonNode empty = request("irish", "breakfast", 2, 15, "vegan", List.of());
        assertThat(empty.get("recipes")).isEmpty();
        assertThat(empty.get("message").asText()).contains("No sample recipes match");
        List<String> withoutWholeChicken = new java.util.ArrayList<>();
        request("vietnamese", "dinner", 2, 120, "none", List.of("chicken-whole-raw"))
                .get("recipes").forEach(r -> withoutWholeChicken.add(r.get("code").asText()));
        assertThat(withoutWholeChicken).isNotEmpty().doesNotContain("vn-chicken-pho");
    }

    @Test void rejectsOverlongDishNames() {
        var response = http.postForEntity("/api/v1/meal-suggestions", Map.of(
                "cuisine", "japanese", "mealType", "dinner", "servings", 2, "maxCookingTimeMinutes", 30,
                "diet", "none", "excludedIngredientCodes", List.of(), "dishName", "a".repeat(121)), JsonNode.class);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(response.getBody().get("code").asText()).isEqualTo("INVALID_PREFERENCES");
    }
}
