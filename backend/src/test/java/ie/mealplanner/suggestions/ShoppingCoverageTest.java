package ie.mealplanner.suggestions;

import ie.mealplanner.PostgresIntegrationTest;
import ie.mealplanner.catalog.ProductRepository;
import ie.mealplanner.productmatches.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import static org.assertj.core.api.Assertions.*;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ShoppingCoverageTest extends PostgresIntegrationTest {
    @Autowired SampleRecipeLibrary library;
    @Autowired ProductRepository products;
    @Autowired ProductMatchesService matches;
    @Autowired TestRestTemplate http;

    @Test void everyActiveRecipeHasProductsForEveryRequiredPurchase() {
        var covered = products.findCoveredIngredientCodes();
        assertThat(covered).contains("salt", "chicken-whole-raw", "egg-whole", "rice-noodles-pho-dry");
        for (var summary : library.summaries()) {
            var recipe = library.shopping(summary.code());
            assertThat(recipe.ingredients()).allSatisfy(i -> assertThat(covered).contains(i.code()));
            var request = new ProductMatchesRequest(recipe.ingredients().stream().map(i ->
                    new ProductMatchesRequest.Item(i.sourceRef() + ":" + i.code(), i.code(), i.quantity(), i.unit())).toList(), null);
            assertThat(matches.matches(request).items()).allSatisfy(i -> assertThat(i.products()).isNotEmpty());
        }
    }

    @Test void unresolvedQuantitiesReturnChoicesWithoutInventedPackCounts() {
        var request = new ProductMatchesRequest(java.util.List.of(
                new ProductMatchesRequest.Item("garlic", "garlic-fresh", null, null)), null);
        var response = http.postForEntity("/api/v1/product-matches", request, ProductMatchesResponse.class);
        assertThat(response.getStatusCode().is2xxSuccessful()).isTrue();
        assertThat(response.getBody().items().getFirst().products()).isNotEmpty().allSatisfy(p -> {
            assertThat(p.packsNeeded()).isNull(); assertThat(p.manualCheckRequired()).isTrue();
        });
    }

    @Test void archivedSourceRecordsCannotBeOfferedAsShoppableRecipes() {
        assertThat(http.getForEntity("/api/v1/sample-recipes/ie-scallion-mashed-potatoes", String.class).getStatusCode().value()).isEqualTo(404);
        assertThat(http.getForEntity("/api/v1/sample-recipes/ie-scallion-mashed-potatoes/shopping", String.class).getStatusCode().value()).isEqualTo(404);
    }
}
