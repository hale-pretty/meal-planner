package ie.mealplanner.productmatches;

import ie.mealplanner.PostgresIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ProductMatchesEndpointTest extends PostgresIntegrationTest {
    @Autowired private TestRestTemplate restTemplate;

    @Test
    void returnsCuratedProductsAndSafePackCalculations() {
        var request = new ProductMatchesRequest(java.util.List.of(
                new ProductMatchesRequest.Item("rice", "white-rice-dry", new java.math.BigDecimal("1500"), "g"),
                new ProductMatchesRequest.Item("fresh-tomato", "tomato-fresh", new java.math.BigDecimal("2"), "each")), "tesco");
        ResponseEntity<ProductMatchesResponse> response = restTemplate.postForEntity(
                "/api/v1/product-matches", request, ProductMatchesResponse.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody().items()).hasSize(2);
        assertThat(response.getBody().items().getFirst().products()).hasSize(1);
        assertThat(response.getBody().items().getFirst().products().getFirst().packsNeeded()).isEqualTo(2L);
        assertThat(response.getBody().items().get(1).products()).singleElement().satisfies(p -> assertThat(p.packsNeeded()).isEqualTo(1L));
    }

    @Test
    void rejectsUnknownIngredientCodes() {
        var request = new ProductMatchesRequest(java.util.List.of(
                new ProductMatchesRequest.Item("unknown", "made-up", java.math.BigDecimal.ONE, "g")), null);
        ResponseEntity<String> response = restTemplate.postForEntity(
                "/api/v1/product-matches", request, String.class);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(response.getBody()).contains("INVALID_PRODUCT_MATCH_REQUEST").doesNotContain("made-up");
    }

    @Test
    void rejectsInvalidQuantitiesAndNonBaseUnitsWithProductMatchErrorCode() {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        for (String payload : java.util.List.of(
                "{\"items\":[{\"key\":\"rice\",\"ingredientCode\":\"white-rice-dry\",\"quantity\":0,\"unit\":\"G\"}],\"retailerCode\":null}",
                "{\"items\":[{\"key\":\"rice\",\"ingredientCode\":\"white-rice-dry\",\"quantity\":1,\"unit\":\"KG\"}],\"retailerCode\":null}")) {
            HttpEntity<String> request = new HttpEntity<>(payload, headers);
            ResponseEntity<String> response = restTemplate.postForEntity("/api/v1/product-matches", request, String.class);
            assertThat(response.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
            assertThat(response.getBody()).contains("INVALID_PRODUCT_MATCH_REQUEST").doesNotContain("quantity\":0");
        }
    }
}
