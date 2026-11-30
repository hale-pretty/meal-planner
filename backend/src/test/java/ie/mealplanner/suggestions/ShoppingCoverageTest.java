package ie.mealplanner.suggestions;

import ie.mealplanner.PostgresIntegrationTest;
import ie.mealplanner.catalog.ProductRepository;
import ie.mealplanner.productmatches.ProductMatchesRequest;
import ie.mealplanner.productmatches.ProductMatchesService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ShoppingCoverageTest extends PostgresIntegrationTest {
    @Autowired SampleRecipeLibrary library;
    @Autowired ProductRepository products;
    @Autowired ProductMatchesService matches;
    @Autowired TestRestTemplate http;

    @Test void everyCuratedRecipeHasStoreProductsForEveryIngredient() {
        var covered = products.findCoveredIngredientCodes();
        assertThat(covered).contains("salt", "chicken-whole-raw", "egg-whole", "rice-noodles-pho-dry");
        for (var recipe : library.all()) {
            assertThat(recipe.ingredients()).allSatisfy(i -> assertThat(covered).contains(i.code()));
            var request = new ProductMatchesRequest(recipe.ingredients().stream()
                    .map(i -> new ProductMatchesRequest.Item(i.code(), i.code(), i.quantity(), i.unit()))
                    .toList(), null);
            assertThat(matches.matches(request).items()).allSatisfy(i -> assertThat(i.products()).isNotEmpty());
        }
    }

    @Test void unknownRecipeCodeReturnsNotFound() {
        assertThat(http.getForEntity("/api/v1/recipes/unknown-dish", String.class).getStatusCode().value()).isEqualTo(404);
    }
}
