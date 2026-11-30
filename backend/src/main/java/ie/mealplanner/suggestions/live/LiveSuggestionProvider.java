package ie.mealplanner.suggestions.live;

import ie.mealplanner.catalog.CatalogLibrary;
import ie.mealplanner.catalog.Ingredient;
import ie.mealplanner.preferences.PreferenceRequest;
import ie.mealplanner.suggestions.MealSuggestionsResponse;
import ie.mealplanner.suggestions.SuggestionProvider;
import java.util.List;
import java.util.Set;

public class LiveSuggestionProvider implements SuggestionProvider {
    private final CatalogLibrary catalog;
    private final ResponsesRecipeClient client;

    public LiveSuggestionProvider(CatalogLibrary catalog, ResponsesRecipeClient client) {
        this.catalog = catalog;
        this.client = client;
    }

    @Override
    public MealSuggestionsResponse suggest(PreferenceRequest request) {
        return client.generate(request, loadEligibleCatalog(request));
    }

    List<Ingredient> loadEligibleCatalog(PreferenceRequest request) {
        Set<String> covered = catalog.coveredIngredientCodes();
        return catalog.ingredients().stream()
                .filter(ingredient -> covered.contains(ingredient.code()))
                .filter(ingredient -> ingredient.permits(request.diet()))
                .filter(ingredient -> !request.excludedIngredientCodes().contains(ingredient.code()))
                .toList();
    }
}
