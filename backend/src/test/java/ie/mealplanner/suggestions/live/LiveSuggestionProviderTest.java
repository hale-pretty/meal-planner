package ie.mealplanner.suggestions.live;

import ie.mealplanner.catalog.Ingredient;
import ie.mealplanner.catalog.IngredientRepository;
import ie.mealplanner.catalog.ProductRepository;
import ie.mealplanner.preferences.*;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class LiveSuggestionProviderTest {
    @Test void sendsOnlyClassifiedCompatibleNonExcludedIngredients() {
        var repository = mock(IngredientRepository.class);
        var products = mock(ProductRepository.class);
        when(products.findCoveredIngredientCodes()).thenReturn(Set.of("potato-fresh", "chicken-breast-raw", "milk-whole", "soy-sauce"));
        var client = mock(ResponsesRecipeClient.class);
        when(repository.findAllByOrderByNameAscCodeAsc()).thenReturn(List.of(
                new Ingredient("potato-fresh", "Potatoes", "fresh"),
                new Ingredient("chicken-breast-raw", "Chicken", "raw"),
                new Ingredient("milk-whole", "Milk", "whole"),
                new Ingredient("soy-sauce", "Soy sauce", "liquid"),
                new Ingredient("tomato-fresh", "Uncovered tomatoes", "fresh"),
                new Ingredient("unclassified", "New ingredient", "unknown")));
        var request = new PreferenceRequest(Cuisine.ANY, MealType.DINNER, 2, 30, Diet.VEGAN, List.of("soy-sauce"), null);
        new LiveSuggestionProvider(repository, client, products).suggest(request);
        verify(client).generate(request, List.of(new LiveSuggestionProvider.CatalogIngredient("potato-fresh", "Potatoes", "fresh")));
    }

    @Test void fishSauceIsNotVegetarianAndAnimalProductsAreNotVegan() {
        assertThat(IngredientPolicy.forCode("fish-sauce").permits(Diet.VEGETARIAN)).isFalse();
        assertThat(IngredientPolicy.forCode("egg-whole").permits(Diet.VEGAN)).isFalse();
        assertThat(IngredientPolicy.forCode("milk-whole").permits(Diet.VEGAN)).isFalse();
        assertThat(IngredientPolicy.forCode("unknown")).isNull();
    }
}
