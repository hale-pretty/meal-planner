package ie.mealplanner.suggestions;

import com.fasterxml.jackson.databind.JsonNode;
import ie.mealplanner.PostgresIntegrationTest;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpStatus;
import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class MealSuggestionsEndpointTest extends PostgresIntegrationTest {
    @Autowired TestRestTemplate http;

    @Test void explicitLiveRequestFailsWhenDisabled() {
        var response = http.postForEntity("/api/v1/meal-suggestions", java.util.Map.of(
                "cuisine", "any", "mealType", "dinner", "servings", 2, "maxCookingTimeMinutes", 30,
                "diet", "none", "excludedIngredientCodes", List.of(), "generationMode", "live"), JsonNode.class);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
        assertThat(response.getBody().get("code").asText()).isEqualTo("GENERATION_UNAVAILABLE");
    }

    private JsonNode request(String cuisine, String meal, int servings, int time, String diet, List<String> excluded) {
        var body = new java.util.LinkedHashMap<String,Object>();
        body.put("cuisine", cuisine); body.put("mealType", meal); body.put("servings", servings);
        body.put("maxCookingTimeMinutes", time); body.put("diet", diet); body.put("excludedIngredientCodes", excluded);
        return http.postForObject("/api/v1/meal-suggestions", body, JsonNode.class);
    }

    @Test void samplesUseTheMainPreferencesWithoutInventingScaledMeals() {
        JsonNode body = request("vietnamese", "dinner", 4, 120, "none", List.of());
        assertThat(body.get("generationMode").asText()).isEqualTo("sample");
        assertThat(body.get("recipes")).isEmpty();
        assertThat(body.get("sampleRecipes")).isNotEmpty();
        JsonNode pho = null;
        for (JsonNode candidate : body.get("sampleRecipes")) {
            assertThat(candidate.get("cuisine").asText()).isEqualTo("Vietnamese");
            assertThat(candidate.get("mealTypes").toString()).contains("dinner");
            assertThat(candidate.get("totalTimeMinutes").asInt()).isLessThanOrEqualTo(120);
            if (candidate.get("code").asText().equals("vn-chicken-pho")) pho = candidate;
        }
        assertThat(pho).isNotNull();
        assertThat(pho.get("originalYield").asText()).isEqualTo("6 Bowls");
        assertThat(pho.has("servings")).isFalse();
        assertThat(pho.has("dietLabels")).isFalse();
        var named = http.postForObject("/api/v1/meal-suggestions", java.util.Map.of(
                "cuisine", "vietnamese", "mealType", "dinner", "servings", 2, "maxCookingTimeMinutes", 120,
                "diet", "none", "excludedIngredientCodes", List.of(), "generationMode", "sample", "dishName", "pho ga"), JsonNode.class);
        assertThat(named.get("sampleRecipes").findValuesAsText("code")).containsExactly("vn-chicken-pho");
    }

    @Test void rejectsUnknownExclusionsAndDoesNotPretendToVerifyDietaryCompatibility() {
        var invalid=request("any","dinner",2,30,"none",List.of("not-a-catalog-code"));
        assertThat(invalid.get("code").asText()).isEqualTo("INVALID_PREFERENCES");
        JsonNode empty=request("irish","breakfast",2,15,"vegan",List.of());
        assertThat(empty.get("sampleRecipes")).isEmpty();
        assertThat(empty.get("message").asText()).contains("No sample recipes match");
        assertThat(request("vietnamese", "dinner", 2, 120, "none", List.of("chicken-whole-raw")).get("sampleRecipes")).isEmpty();
    }

    @Test void rejectsOverlongDishNames() {
        var response = http.postForEntity("/api/v1/meal-suggestions", java.util.Map.of(
                "cuisine", "japanese", "mealType", "dinner", "servings", 2, "maxCookingTimeMinutes", 30,
                "diet", "none", "excludedIngredientCodes", List.of(), "dishName", "a".repeat(121)), JsonNode.class);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(response.getBody().get("code").asText()).isEqualTo("INVALID_PREFERENCES");
    }
}
