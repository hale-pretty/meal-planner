package ie.mealplanner.suggestions;

import com.fasterxml.jackson.databind.ObjectMapper;
import ie.mealplanner.preferences.*;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.*;

class SampleSuggestionProviderTest {
    private final SampleRecipeLibrary library = new SampleRecipeLibrary(new ObjectMapper());
    private final SampleSuggestionProvider provider = new SampleSuggestionProvider(library);

    @Test void everyLibraryCuisineIsSelectableAndMainPreferencesFilterTogether() {
        for (Cuisine cuisine : Cuisine.values()) {
            var response = provider.suggest(new PreferenceRequest(cuisine, MealType.DINNER, 2, 120,
                    Diet.NONE, List.of(), null));
            var expected = library.summaries().stream()
                    .filter(r -> cuisine == Cuisine.ANY || r.cuisine().equalsIgnoreCase(cuisine.code()))
                    .filter(r -> r.mealTypes().contains("dinner"))
                    .filter(r -> r.totalTimeMinutes() != null && r.totalTimeMinutes() <= 120).toList();
            assertThat(response.sampleRecipes()).isEqualTo(expected);
        }
        assertThat(library.summaries()).allSatisfy(r -> assertThat(Cuisine.fromCode(r.cuisine().toLowerCase(java.util.Locale.ROOT))).isNotNull());
    }

    @Test void nativeDishSearchIgnoresAccentsAndRespectsTheTimeLimit() {
        var request = new PreferenceRequest(Cuisine.VIETNAMESE, MealType.DINNER, 8, 120,
                Diet.NONE, List.of(), null, "  pho ga  ");
        var matches = provider.suggest(request).sampleRecipes();
        assertThat(matches).extracting(SampleRecipeSummary::code).containsExactly("vn-chicken-pho");
        assertThat(matches.getFirst().originalYield()).isEqualTo("6 Bowls");
        assertThat(provider.suggest(new PreferenceRequest(Cuisine.VIETNAMESE, MealType.DINNER, 8, 30,
                Diet.NONE, List.of(), null, "phở gà")).sampleRecipes()).isEmpty();
    }

    @Test void anyTimeKeepsRecipesWhoseSourcesDoNotPublishATotal() {
        var response = provider.suggest(new PreferenceRequest(Cuisine.IRISH, MealType.DINNER, 2, 0,
                Diet.NONE, List.of(), null, "scallion mashed potatoes"));
        assertThat(response.sampleRecipes()).extracting(SampleRecipeSummary::code).containsExactly("ie-scallion-mashed-potatoes");
        assertThat(response.sampleRecipes().getFirst().totalTimeMinutes()).isNull();
    }

    @Test void unverifiedDietAndExclusionRequestsNeverReturnMisleadingMatches() {
        assertThat(provider.suggest(new PreferenceRequest(Cuisine.ANY, MealType.DINNER, 2, 30,
                Diet.VEGAN, List.of(), null)).sampleRecipes()).isEmpty();
        assertThat(provider.suggest(new PreferenceRequest(Cuisine.ANY, MealType.DINNER, 2, 30,
                Diet.NONE, List.of("potato-fresh"), null)).sampleRecipes()).isEmpty();
    }
}
