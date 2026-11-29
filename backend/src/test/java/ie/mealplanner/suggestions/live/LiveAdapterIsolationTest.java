package ie.mealplanner.suggestions.live;

import com.fasterxml.jackson.databind.JsonNode;
import ie.mealplanner.PostgresIntegrationTest;
import ie.mealplanner.catalog.IngredientRepository;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "meal-planner.live.enabled=true", "meal-planner.live.provider=openai", "meal-planner.live.api-key=test-only", "meal-planner.live.model=test-model"})
class LiveAdapterIsolationTest extends PostgresIntegrationTest {
    @Autowired TestRestTemplate http;
    @Autowired IngredientRepository ingredients;
    @MockitoSpyBean LiveSuggestionProvider live;

    @Test void enabledAdapterAdvertisesLiveButExplicitSamplesBypassIt() {
        JsonNode options = http.getForObject("/api/v1/options", JsonNode.class);
        assertThat(options.get("generationMode").asText()).isEqualTo("live");
        JsonNode result = http.postForObject("/api/v1/meal-suggestions", Map.of("cuisine", "any", "mealType", "dinner",
                "generationMode", "sample", "servings", 2, "maxCookingTimeMinutes", 45, "diet", "none", "excludedIngredientCodes", List.of()), JsonNode.class);
        assertThat(result.get("generationMode").asText()).isEqualTo("sample");
        assertThat(result.get("sampleRecipes")).isNotEmpty();
        result.get("sampleRecipes").forEach(recipe ->
                assertThat(recipe.get("totalTimeMinutes").asInt()).isLessThanOrEqualTo(45));
        assertThat(options.toString() + result).doesNotContain("test-only", "test-model", "api.openai.com", "api-key");
        verify(live, never()).suggest(any(), any());
    }

    @Test void policyCoversEverySeededIngredient() {
        assertThat(ingredients.findAllByOrderByNameAscCodeAsc()).hasSizeGreaterThanOrEqualTo(70).allSatisfy(ingredient ->
                assertThat(IngredientPolicy.forCode(ingredient.getCode())).as(ingredient.getCode()).isNotNull());
    }
}
