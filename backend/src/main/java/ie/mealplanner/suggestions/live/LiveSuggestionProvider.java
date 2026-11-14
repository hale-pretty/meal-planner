package ie.mealplanner.suggestions.live;

import ie.mealplanner.catalog.IngredientRepository;
import ie.mealplanner.preferences.PreferenceRequest;
import ie.mealplanner.suggestions.MealSuggestionsResponse;
import ie.mealplanner.suggestions.SuggestionProvider;
import java.util.List;

public final class LiveSuggestionProvider implements SuggestionProvider {
    public record CatalogIngredient(String code, String name, String form) { }
    private final IngredientRepository ingredients;
    private final ResponsesRecipeClient client;

    public LiveSuggestionProvider(IngredientRepository ingredients, ResponsesRecipeClient client) {
        this.ingredients = ingredients;
        this.client = client;
    }

    @Override
    public MealSuggestionsResponse suggest(PreferenceRequest request) {
        return suggest(request, new GenerationContext());
    }

    public MealSuggestionsResponse suggest(PreferenceRequest request, GenerationContext context) {
        context.remaining();
        List<CatalogIngredient> catalog = ingredients.findAllByOrderByNameAscCodeAsc().stream()
                .filter(ingredient -> IngredientPolicy.forCode(ingredient.getCode()) != null)
                .filter(ingredient -> IngredientPolicy.forCode(ingredient.getCode()).permits(request.diet()))
                .filter(ingredient -> !request.excludedIngredientCodes().contains(ingredient.getCode()))
                .map(ingredient -> new CatalogIngredient(ingredient.getCode(), ingredient.getName(), ingredient.getForm()))
                .toList();
        context.remaining();
        return client.generate(request, catalog, context);
    }
}
