package ie.mealplanner.suggestions.live;

import com.fasterxml.jackson.databind.JsonNode;
import ie.mealplanner.catalog.CatalogLibrary;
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
class LiveAdapterIsolationTest {
    @Autowired TestRestTemplate http;
    @Autowired CatalogLibrary catalog;
    @MockitoSpyBean LiveSuggestionProvider live;

    @Test void enabledAdapterAdvertisesLiveButExplicitSamplesBypassIt() {
        JsonNode options = http.getForObject("/api/v1/options", JsonNode.class);
        assertThat(options.get("generationMode").asText()).isEqualTo("live");
        JsonNode result = http.postForObject("/api/v1/meal-suggestions", Map.of("cuisine", "any", "mealType", "dinner",
                "generationMode", "sample", "servings", 2, "maxCookingTimeMinutes", 45, "diet", "none", "excludedIngredientCodes", List.of()), JsonNode.class);
        assertThat(result.get("generationMode").asText()).isEqualTo("sample");
        assertThat(result.get("recipes")).isNotEmpty();
        result.get("recipes").forEach(recipe ->
                assertThat(recipe.get("cookingTimeMinutes").asInt()).isLessThanOrEqualTo(45));
        assertThat(options.toString() + result).doesNotContain("test-only", "test-model", "api.openai.com", "api-key");
        verify(live, never()).suggest(any());
    }

    @Test void catalogCoversAllProductsAndIngredients() {
        assertThat(catalog.ingredients()).hasSizeGreaterThanOrEqualTo(79);
        assertThat(catalog.products()).hasSizeGreaterThanOrEqualTo(75).allSatisfy(product ->
                assertThat(catalog.ingredient(product.ingredientCode())).isNotNull());
    }
}
