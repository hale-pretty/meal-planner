package ie.mealplanner.suggestions.live;

import com.fasterxml.jackson.databind.ObjectMapper;
import ie.mealplanner.catalog.CatalogLibrary;
import ie.mealplanner.catalog.Ingredient;
import ie.mealplanner.catalog.PackUnit;
import ie.mealplanner.catalog.Retailer;
import ie.mealplanner.preferences.*;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class LiveSuggestionProviderTest {
    @Test void sendsDietCompatibleNonExcludedIngredients() {
        var tesco = new Retailer("tesco", "Tesco", "https://www.tesco.ie");
        var potatoes = new Ingredient("potato-fresh", "Potatoes", "fresh", PackUnit.G, true, true);
        var chicken = new Ingredient("chicken-breast-raw", "Chicken", "raw", PackUnit.G, false, false);
        var milk = new Ingredient("milk-whole", "Milk", "whole", PackUnit.ML, true, false);
        var soySauce = new Ingredient("soy-sauce", "Soy sauce", null, PackUnit.ML, true, true);

        var catalog = new CatalogLibrary(
                List.of(potatoes, chicken, milk, soySauce),
                List.of(tesco));
        var client = mock(ResponsesRecipeClient.class);
        var request = new PreferenceRequest(Cuisine.ANY, MealType.DINNER, 2, 30, Diet.VEGAN, List.of("soy-sauce"), null);
        new LiveSuggestionProvider(catalog, client).suggest(request);
        verify(client).generate(request, List.of(potatoes));
    }

    @Test void fishSauceIsNotVegetarianAndAnimalProductsAreNotVegan() {
        var catalog = new CatalogLibrary(new ObjectMapper());
        assertThat(catalog.ingredient("fish-sauce").permits(Diet.VEGETARIAN)).isFalse();
        assertThat(catalog.ingredient("egg-whole").permits(Diet.VEGAN)).isFalse();
        assertThat(catalog.ingredient("milk-whole").permits(Diet.VEGAN)).isFalse();
        assertThat(catalog.ingredient("unknown")).isNull();
    }
}
