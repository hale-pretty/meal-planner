package ie.mealplanner.suggestions;

import com.fasterxml.jackson.databind.ObjectMapper;
import ie.mealplanner.catalog.CatalogLibrary;
import ie.mealplanner.preferences.*;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.*;

class SampleSuggestionProviderTest {
    private final ObjectMapper mapper = new ObjectMapper();
    private final CatalogLibrary catalog = new CatalogLibrary(mapper);
    private final SampleRecipeLibrary library = new SampleRecipeLibrary(mapper, catalog);
    private final SampleSuggestionProvider provider = new SampleSuggestionProvider(library, catalog);

    @Test void everyCuisineIsSelectableAndMainPreferencesFilterTogether() {
        for (Cuisine cuisine : Cuisine.values()) {
            var response = provider.suggest(new PreferenceRequest(cuisine, MealType.DINNER, 2, 120,
                    Diet.NONE, List.of(), null));
            var expectedCodes = library.curated().stream()
                    .filter(r -> cuisine == Cuisine.ANY || r.cuisine().equals(cuisine.code()))
                    .filter(r -> r.mealTypes().contains("dinner"))
                    .filter(r -> r.cookingTimeMinutes() <= 120)
                    .map(SampleRecipeLibrary.CuratedRecipe::code)
                    .toList();
            assertThat(response.recipes()).extracting(MealSuggestionsResponse.Recipe::code).isEqualTo(expectedCodes);
        }
    }

    @Test void nativeDishSearchIgnoresAccentsAndRespectsTheTimeLimit() {
        var request = new PreferenceRequest(Cuisine.VIETNAMESE, MealType.DINNER, 4, 120,
                Diet.NONE, List.of(), null, "  pho ga  ");
        var matches = provider.suggest(request).recipes();
        assertThat(matches).extracting(MealSuggestionsResponse.Recipe::code).containsExactly("vn-chicken-pho");
        assertThat(matches.getFirst().servings()).isEqualTo(6);
        assertThat(matches.getFirst().mealType()).isEqualTo("dinner");
        assertThat(provider.suggest(new PreferenceRequest(Cuisine.VIETNAMESE, MealType.DINNER, 4, 30,
                Diet.NONE, List.of(), null, "phở gà")).recipes()).isEmpty();
    }

    @Test void dietAndExclusionsApplyToUnifiedIngredients() {
        var vegetarian = provider.suggest(new PreferenceRequest(Cuisine.ANY, MealType.BREAKFAST, 2, 0,
                Diet.VEGETARIAN, List.of(), null));
        assertThat(vegetarian.recipes()).isNotEmpty();
        for (var recipe : vegetarian.recipes()) {
            assertThat(recipe.dietLabels()).contains("vegetarian");
            assertThat(recipe.ingredients()).allSatisfy(i ->
                    assertThat(catalog.ingredient(i.code()).permits(Diet.VEGETARIAN)).isTrue());
        }
        assertThat(provider.suggest(new PreferenceRequest(Cuisine.VIETNAMESE, MealType.DINNER, 2, 0,
                Diet.NONE, List.of("chicken-whole-raw"), null)).recipes())
                .extracting(MealSuggestionsResponse.Recipe::code)
                .isNotEmpty()
                .doesNotContain("vn-chicken-pho");
    }
}
