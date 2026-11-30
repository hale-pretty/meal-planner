package ie.mealplanner.suggestions.live;

import com.fasterxml.jackson.databind.ObjectMapper;
import ie.mealplanner.catalog.CatalogLibrary;
import ie.mealplanner.catalog.Ingredient;
import ie.mealplanner.catalog.PackUnit;
import ie.mealplanner.catalog.Product;
import ie.mealplanner.catalog.Retailer;
import ie.mealplanner.preferences.*;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class LiveSuggestionProviderTest {
    @Test void sendsOnlyCoveredCompatibleNonExcludedIngredients() {
        var tesco = new Retailer("tesco", "Tesco", "https://www.tesco.ie");
        var potatoes = new Ingredient("potato-fresh", "Potatoes", "fresh", PackUnit.G, true, true);
        var chicken = new Ingredient("chicken-breast-raw", "Chicken", "raw", PackUnit.G, false, false);
        var milk = new Ingredient("milk-whole", "Milk", "whole", PackUnit.ML, true, false);
        var soySauce = new Ingredient("soy-sauce", "Soy sauce", null, PackUnit.ML, true, true);
        var uncovered = new Ingredient("tomato-fresh", "Uncovered tomatoes", "fresh", PackUnit.EACH, true, true);

        Product prod1 = new Product("potato-fresh", tesco, "Potatoes", "https://www.tesco.ie/p1", new BigDecimal("1000"), PackUnit.G, "1 kg", LocalDate.of(2026, 11, 24));
        Product prod2 = new Product("chicken-breast-raw", tesco, "Chicken", "https://www.tesco.ie/p2", new BigDecimal("500"), PackUnit.G, "500 g", LocalDate.of(2026, 11, 24));
        Product prod3 = new Product("milk-whole", tesco, "Milk", "https://www.tesco.ie/p3", new BigDecimal("1000"), PackUnit.ML, "1 litre", LocalDate.of(2026, 11, 24));
        Product prod4 = new Product("soy-sauce", tesco, "Soy sauce", "https://www.tesco.ie/p4", new BigDecimal("150"), PackUnit.ML, "150 ml", LocalDate.of(2026, 11, 24));

        var catalog = new CatalogLibrary(
                List.of(potatoes, chicken, milk, soySauce, uncovered),
                List.of(tesco),
                List.of(prod1, prod2, prod3, prod4));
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
