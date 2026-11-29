package ie.mealplanner.catalog;

import ie.mealplanner.PostgresIntegrationTest;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.stream.Stream;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.NONE)
class CatalogPersistenceTest extends PostgresIntegrationTest {
    @Autowired private IngredientRepository ingredients;
    @Autowired private RetailerRepository retailers;
    @Autowired private ProductRepository products;
    @Autowired private Flyway flyway;
    @Autowired private JdbcTemplate database;

    @Test
    void freshMigrationCreatesTheReviewedCatalog() {
        assertThat(ingredients.count()).isGreaterThanOrEqualTo(70);
        assertThat(retailers.count()).isEqualTo(3);
        assertThat(products.count()).isEqualTo(75);
        assertThat(flyway.info().applied()).hasSize(1);
        assertThat(flyway.validateWithResult().validationSuccessful).isTrue();
        assertThat(ingredients.findByCode("tomato-fresh").orElseThrow().getId())
                .isNotEqualTo(ingredients.findByCode("tomato-canned").orElseThrow().getId());
        assertThat(retailers.findByCode("tesco")).isPresent();
        assertThat(retailers.findByCode("dunnes")).isPresent();
        assertThat(retailers.findByCode("asia-market")).isPresent();
    }

    @Test
    @Transactional(readOnly = true)
    void productLookupUsesIngredientIdentityAndOptionalRetailer() {
        assertThat(products.findMatches("white-rice-dry", null)).hasSize(1);
        assertThat(products.findMatches("white-rice-dry", "tesco"))
                .singleElement().satisfies(product -> {
                    assertThat(product.getRetailer().getCode()).isEqualTo("tesco");
                    assertThat(product.getIngredient().getCode()).isEqualTo("white-rice-dry");
                    assertThat(product.getPackQuantity()).isEqualByComparingTo(new BigDecimal("1000"));
                    assertThat(product.getPackUnit()).isEqualTo(PackUnit.G);
                    assertThat(product.getVerifiedOn()).isEqualTo(LocalDate.of(2026, 11, 24));
                });
        assertThat(products.findMatches("white-rice-dry", "dunnes")).isEmpty();
        assertThat(products.findMatches("white-rice-dry", "unknown")).isEmpty();
        assertThat(products.findMatches("white-rice-dry' OR '1'='1", null)).isEmpty();
        assertThat(products.findMatches("tomato-canned", null)).hasSize(2);
        assertThat(products.findMatches("tomato-fresh", null)).hasSize(1);
        assertThat(products.findMatches("fish-sauce", null)).hasSize(1);
    }

    @Test
    @Transactional(readOnly = true)
    void productsKeepIngredientReviewAndPackInformation() {
        assertThat(products.findMatches("milk-whole", null))
                .hasSize(2).allSatisfy(product -> {
                    assertThat(product.getIngredient().getCode()).isEqualTo("milk-whole");
                    assertThat(product.getPackUnit()).isEqualTo(PackUnit.ML);
                    assertThat(product.getPackQuantity()).isEqualByComparingTo("1000");
                    assertThat(product.getIngredientReviewedOn()).isEqualTo(LocalDate.of(2026, 11, 24));
                });
        assertThat(products.findMatches("onion-fresh", "tesco")).singleElement().satisfies(product -> {
            assertThat(product.getPackQuantity()).isNull();
            assertThat(product.getPackUnit()).isNull();
            assertThat(product.getPackLabel()).contains("Loose");
        });
    }

    static Stream<String> invalidCatalogWrites() {
        String product = "INSERT INTO product (ingredient_id, retailer_id, name, product_url, pack_label, pack_quantity, pack_unit, verified_on, ingredient_reviewed_on) ";
        String suffix = " FROM product LIMIT 1";
        return Stream.of(
                "INSERT INTO ingredient(code, name, form) VALUES ('white-rice-dry', 'Duplicate', 'dry')",
                "INSERT INTO ingredient(code, name, form) VALUES ('fixture', ' ', 'dry')",
                "INSERT INTO ingredient(code, name, form) VALUES ('fixture', 'Fixture', NULL)",
                "INSERT INTO retailer(code, name, website_url) VALUES ('tesco', 'Duplicate', 'https://fixture.invalid')",
                product + "SELECT ingredient_id, retailer_id, name, product_url, pack_label, pack_quantity, pack_unit, verified_on, ingredient_reviewed_on" + suffix,
                product + "SELECT -1, retailer_id, 'Fixture', 'https://fixture.invalid/item', 'Fixture', 1, 'G', CURRENT_DATE, CURRENT_DATE" + suffix,
                product + "SELECT ingredient_id, -1, 'Fixture', 'https://fixture.invalid/item', 'Fixture', 1, 'G', CURRENT_DATE, CURRENT_DATE" + suffix,
                product + "SELECT ingredient_id, retailer_id, 'Fixture', 'https://fixture.invalid/item', 'Fixture', -1, 'G', CURRENT_DATE, CURRENT_DATE" + suffix,
                product + "SELECT ingredient_id, retailer_id, 'Fixture', 'https://fixture.invalid/item', 'Fixture', 0, 'G', CURRENT_DATE, CURRENT_DATE" + suffix,
                product + "SELECT ingredient_id, retailer_id, 'Fixture', 'https://fixture.invalid/item', 'Fixture', 1, NULL, CURRENT_DATE, CURRENT_DATE" + suffix,
                product + "SELECT ingredient_id, retailer_id, 'Fixture', 'https://fixture.invalid/item', 'Fixture', NULL, 'G', CURRENT_DATE, CURRENT_DATE" + suffix,
                product + "SELECT ingredient_id, retailer_id, 'Fixture', 'https://fixture.invalid/item', 'Fixture', 1, 'KG', CURRENT_DATE, CURRENT_DATE" + suffix,
                product + "SELECT ingredient_id, retailer_id, 'Fixture', 'http://fixture.invalid/item', 'Fixture', 1, 'G', CURRENT_DATE, CURRENT_DATE" + suffix,
                product + "SELECT ingredient_id, retailer_id, 'Fixture', 'https://fixture.invalid/item', 'Fixture', 1, 'G', NULL, CURRENT_DATE" + suffix,
                product + "SELECT ingredient_id, retailer_id, 'Fixture', 'https://fixture.invalid/item', 'Fixture', 1, 'G', CURRENT_DATE, NULL" + suffix
        );
    }

    @ParameterizedTest
    @MethodSource("invalidCatalogWrites")
    void databaseRejectsInvalidCatalogData(String sql) {
        assertThatThrownBy(() -> database.execute(sql)).isInstanceOf(DataIntegrityViolationException.class);
    }
}
