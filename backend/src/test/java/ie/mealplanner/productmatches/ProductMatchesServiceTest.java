package ie.mealplanner.productmatches;

import ie.mealplanner.catalog.CatalogLibrary;
import ie.mealplanner.catalog.Ingredient;
import ie.mealplanner.catalog.PackUnit;
import ie.mealplanner.catalog.Product;
import ie.mealplanner.catalog.Retailer;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class ProductMatchesServiceTest {
    private static final Retailer TESCO = new Retailer("tesco", "Tesco", "https://www.tesco.ie");
    private static final Ingredient RICE = new Ingredient("rice", "Rice", "dry", PackUnit.G, true, true);

    @Test
    void calculatesPackCountsUpwardForMatchingBaseUnitAndFlagsIncompatibleUnits() {
        Product rice = new Product("rice", TESCO, "Rice", "https://www.tesco.ie/rice", new BigDecimal("1000"), PackUnit.G, "1 kg", LocalDate.of(2026, 10, 22));
        Product milk = new Product("rice", TESCO, "Milk", "https://www.tesco.ie/milk", new BigDecimal("1000"), PackUnit.ML, "1 litre", LocalDate.of(2026, 10, 22));
        var service = new ProductMatchesService(new CatalogLibrary(List.of(RICE), List.of(TESCO), List.of(rice, milk)));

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
        Product looseOnion = new Product("rice", TESCO, "Loose onion", "https://www.tesco.ie/onion", null, null, "Loose", LocalDate.of(2026, 10, 22));
        Product eachProduct = new Product("rice", TESCO, "Onion", "https://www.tesco.ie/onion-each", BigDecimal.ONE, PackUnit.EACH, "Each", LocalDate.of(2026, 10, 22));
        var service = new ProductMatchesService(new CatalogLibrary(List.of(RICE), List.of(TESCO), List.of(looseOnion, eachProduct)));

        var result = service.matches(new ProductMatchesRequest(List.of(
                new ProductMatchesRequest.Item("rice-key", "rice", new BigDecimal("500"), "G")), "tesco"));

        assertThat(result.items().getFirst().products()).allSatisfy(product -> {
            assertThat(product.packsNeeded()).isNull();
            assertThat(product.manualCheckRequired()).isTrue();
        });
    }
}
