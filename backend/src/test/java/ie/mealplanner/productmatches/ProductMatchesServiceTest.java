package ie.mealplanner.productmatches;

import ie.mealplanner.catalog.Ingredient;
import ie.mealplanner.catalog.IngredientRepository;
import ie.mealplanner.catalog.PackUnit;
import ie.mealplanner.catalog.Product;
import ie.mealplanner.catalog.ProductRepository;
import ie.mealplanner.catalog.Retailer;
import ie.mealplanner.catalog.RetailerRepository;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class ProductMatchesServiceTest {
    private ProductRepository products;
    private IngredientRepository ingredients;
    private RetailerRepository retailers;
    private ProductMatchesService service;

    @BeforeEach
    void setUp() {
        products = mock(ProductRepository.class);
        ingredients = mock(IngredientRepository.class);
        retailers = mock(RetailerRepository.class);
        service = new ProductMatchesService(products, ingredients, retailers);
        when(ingredients.findByCode("rice")).thenReturn(Optional.of(new Ingredient("rice", "Rice", "dry")));
        when(retailers.findByCode("tesco")).thenReturn(Optional.of(new Retailer("tesco", "Tesco", "https://tesco.ie")));
    }

    @Test
    void calculatesPackCountsUpwardForMatchingBaseUnitAndFlagsIncompatibleUnits() {
        Retailer tesco = new Retailer("tesco", "Tesco", "https://tesco.ie");
        Ingredient riceIngredient = new Ingredient("rice", "Rice", "dry");
        Product rice = new Product(riceIngredient, tesco, "Rice", "https://tesco.ie/rice", "1 kg", new BigDecimal("1000"), PackUnit.G, LocalDate.of(2026, 10, 22), LocalDate.of(2026, 10, 22));
        Product milk = new Product(riceIngredient, tesco, "Milk", "https://tesco.ie/milk", "1 litre", new BigDecimal("1000"), PackUnit.ML, LocalDate.of(2026, 10, 22), LocalDate.of(2026, 10, 22));
        when(products.findMatches("rice", "tesco")).thenReturn(List.of(rice, milk));

        var result = service.matches(new ProductMatchesRequest(List.of(
                new ProductMatchesRequest.Item("rice-key", "rice", new BigDecimal("1010"), "G")), "tesco"));

        assertThat(result.items()).singleElement().satisfies(item -> {
            assertThat(item.products()).extracting(ProductMatchesResponse.ProductMatch::packsNeeded)
                    .containsExactly(2L, null);
            assertThat(item.products()).extracting(ProductMatchesResponse.ProductMatch::manualCheckRequired)
                    .containsExactly(false, true);
        });
    }

    @Test
    void loosePackAndMismatchedUnitRemainVisibleForManualChecking() {
        Retailer tesco = new Retailer("tesco", "Tesco", "https://tesco.ie");
        Ingredient riceIngredient = new Ingredient("rice", "Rice", "dry");
        Product looseOnion = new Product(riceIngredient, tesco, "Loose onion", "https://tesco.ie/onion", "Loose", null, null, LocalDate.of(2026, 10, 22), LocalDate.of(2026, 10, 22));
        Product eachProduct = new Product(riceIngredient, tesco, "Onion", "https://tesco.ie/onion-each", "Each", BigDecimal.ONE, PackUnit.EACH, LocalDate.of(2026, 10, 22), LocalDate.of(2026, 10, 22));
        when(products.findMatches("rice", "tesco")).thenReturn(List.of(looseOnion, eachProduct));

        var result = service.matches(new ProductMatchesRequest(List.of(
                new ProductMatchesRequest.Item("rice-key", "rice", new BigDecimal("500"), "G")), "tesco"));

        assertThat(result.items().getFirst().products()).allSatisfy(product -> {
            assertThat(product.packsNeeded()).isNull();
            assertThat(product.manualCheckRequired()).isTrue();
        });
    }
}
