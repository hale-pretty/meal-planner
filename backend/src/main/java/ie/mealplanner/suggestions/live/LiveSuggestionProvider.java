package ie.mealplanner.suggestions.live;

import ie.mealplanner.catalog.Ingredient;
import ie.mealplanner.catalog.IngredientRepository;
import ie.mealplanner.catalog.ProductRepository;
import ie.mealplanner.preferences.PreferenceRequest;
import ie.mealplanner.suggestions.MealSuggestionsResponse;
import ie.mealplanner.suggestions.SuggestionProvider;
import java.util.List;
import java.util.Set;
import org.springframework.transaction.annotation.Transactional;

public class LiveSuggestionProvider implements SuggestionProvider {
    public record CatalogIngredient(String code, String name, String form) { }

    private final IngredientRepository ingredients;
    private final ResponsesRecipeClient client;
    private final ProductRepository products;

    public LiveSuggestionProvider(IngredientRepository ingredients, ResponsesRecipeClient client, ProductRepository products) {
        this.ingredients = ingredients;
        this.client = client;
        this.products = products;
    }

    @Override
    public MealSuggestionsResponse suggest(PreferenceRequest request) {
        List<CatalogIngredient> catalog = loadEligibleCatalog(request);
        return client.generate(request, catalog);
    }

    @Transactional(readOnly = true)
    List<CatalogIngredient> loadEligibleCatalog(PreferenceRequest request) {
        Set<String> covered = products.findCoveredIngredientCodes();
        List<Ingredient> allIngredients = ingredients.findAllByOrderByNameAscCodeAsc();
        return allIngredients.stream()
                .filter(ingredient -> covered.contains(ingredient.getCode()))
                .filter(ingredient -> IngredientPolicy.forCode(ingredient.getCode()) != null)
                .filter(ingredient -> IngredientPolicy.forCode(ingredient.getCode()).permits(request.diet()))
                .filter(ingredient -> !request.excludedIngredientCodes().contains(ingredient.getCode()))
                .map(ingredient -> new CatalogIngredient(ingredient.getCode(), ingredient.getName(), ingredient.getForm()))
                .toList();
    }
}
