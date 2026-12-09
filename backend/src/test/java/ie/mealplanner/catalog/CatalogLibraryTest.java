package ie.mealplanner.catalog;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.function.BiConsumer;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class CatalogLibraryTest {
    private final ObjectMapper mapper = new ObjectMapper();
    private final CatalogLibrary catalog = new CatalogLibrary(mapper);

    @Test
    void loadsNormalizedInMemoryCatalogWithCleanLabelsAndAlignedUnits() {
        assertThat(catalog.ingredients()).hasSizeGreaterThanOrEqualTo(79);
        assertThat(catalog.retailers()).hasSize(3);
        assertThat(catalog.products()).hasSizeGreaterThanOrEqualTo(75);
        assertThat(catalog.findIngredient("tomato-fresh")).isPresent();
        assertThat(catalog.findIngredient("tomato-canned")).isPresent();
        assertThat(catalog.findRetailer("tesco")).isPresent();
        assertThat(catalog.findRetailer("dunnes")).isPresent();
        assertThat(catalog.findRetailer("asia-market")).isPresent();

        assertThat(catalog.ingredients()).allSatisfy(ingredient -> {
            assertThat(ingredient.name()).isNotBlank().hasSizeLessThanOrEqualTo(120);
            assertThat(ingredient.form()).isNotEqualToIgnoringCase("As sold");
            assertThat(ingredient.unit()).isIn(PackUnit.G, PackUnit.ML, PackUnit.EACH);
            if (ingredient.vegan()) {
                assertThat(ingredient.vegetarian()).isTrue();
            }
        });

        assertThat(catalog.ingredient("salt").form()).isNull();
        assertThat(catalog.ingredient("chicken-whole-raw").name()).isEqualTo("Whole chicken");
        assertThat(catalog.ingredient("chicken-whole-raw").form()).isEqualTo("raw");
        assertThat(catalog.ingredient("rice-noodles-pho-dry").name()).isEqualTo("Pho rice noodles");
        assertThat(catalog.ingredient("rice-noodles-pho-dry").form()).isEqualTo("dry");

        assertThat(catalog.products()).allSatisfy(product -> {
            assertThat(product.name()).isNotBlank().hasSizeLessThanOrEqualTo(200);
            assertThat(product.packLabel()).isNotBlank().isNotEqualTo(product.name());
            if (product.packUnit() != null) {
                assertThat(product.packUnit()).isEqualTo(catalog.ingredient(product.ingredientCode()).unit());
            }
        });
    }

    @Test
    void productLookupUsesIngredientIdentityAndOptionalRetailer() {
        assertThat(catalog.findProducts("white-rice-dry", null)).hasSize(1);
        assertThat(catalog.findProducts("white-rice-dry", "tesco"))
                .singleElement().satisfies(product -> {
                    assertThat(product.retailer().code()).isEqualTo("tesco");
                    assertThat(product.ingredientCode()).isEqualTo("white-rice-dry");
                    assertThat(product.packQuantity()).isEqualByComparingTo(new BigDecimal("1000"));
                    assertThat(product.packUnit()).isEqualTo(PackUnit.G);
                    assertThat(product.verifiedOn()).isEqualTo(LocalDate.of(2026, 11, 24));
                });
        assertThat(catalog.findProducts("white-rice-dry", "dunnes")).isEmpty();
        assertThat(catalog.findProducts("white-rice-dry", "unknown")).isEmpty();
        assertThat(catalog.findProducts("white-rice-dry' OR '1'='1", null)).isEmpty();
        assertThat(catalog.findProducts("tomato-canned", null)).hasSize(2);
        assertThat(catalog.findProducts("tomato-fresh", null)).hasSize(1);
        assertThat(catalog.findProducts("fish-sauce", null)).hasSize(1);
        assertThat(catalog.findProducts("milk-whole", null)).hasSize(2).allSatisfy(product -> {
            assertThat(product.packUnit()).isEqualTo(PackUnit.ML);
            assertThat(product.packQuantity()).isEqualByComparingTo("1000");
        });
        assertThat(catalog.findProducts("onion-fresh", "tesco")).singleElement().satisfies(product -> {
            assertThat(product.packQuantity()).isNull();
            assertThat(product.packUnit()).isNull();
            assertThat(product.packLabel()).contains("Loose");
        });
    }

    static Stream<BiConsumer<ObjectNode, ObjectNode>> invalidCatalogMutations() {
        return Stream.of(
                // Duplicate ingredient code
                (ings, prods) -> ((ArrayNode) ings.get("ingredients")).add(ings.at("/ingredients/0").deepCopy()),
                // Blank ingredient name
                (ings, prods) -> ((ObjectNode) ings.at("/ingredients/0")).put("name", "   "),
                // Legacy "As sold" sentinel form rejected
                (ings, prods) -> ((ObjectNode) ings.at("/ingredients/0")).put("form", "As sold"),
                // Vegan cannot be non-vegetarian
                (ings, prods) -> ((ObjectNode) ings.at("/ingredients/0")).put("vegetarian", false).put("vegan", true),
                // Unsupported base unit
                (ings, prods) -> ((ObjectNode) ings.at("/ingredients/0")).put("unit", "KG"),
                // Duplicate retailer code
                (ings, prods) -> ((ArrayNode) prods.get("retailers")).add(prods.at("/retailers/0").deepCopy()),
                // Duplicate (retailer, productUrl)
                (ings, prods) -> ((ArrayNode) prods.get("products")).add(prods.at("/products/0").deepCopy()),
                // Unknown ingredientCode
                (ings, prods) -> ((ObjectNode) prods.at("/products/0")).put("ingredientCode", "missing-item"),
                // Unknown retailerCode
                (ings, prods) -> ((ObjectNode) prods.at("/products/0")).put("retailerCode", "missing-store"),
                // Product title > 200 chars (Chrome extension limit)
                (ings, prods) -> ((ObjectNode) prods.at("/products/0")).put("name", "x".repeat(201)),
                // Negative or zero packQuantity
                (ings, prods) -> ((ObjectNode) prods.at("/products/0")).put("packQuantity", -1),
                (ings, prods) -> ((ObjectNode) prods.at("/products/0")).put("packQuantity", 0),
                // Mismatched nullness on packQuantity / packUnit
                (ings, prods) -> ((ObjectNode) prods.at("/products/0")).putNull("packUnit"),
                (ings, prods) -> ((ObjectNode) prods.at("/products/0")).putNull("packQuantity"),
                // Product packUnit mismatched with canonical ingredient unit
                (ings, prods) -> ((ObjectNode) prods.at("/products/0")).put("packUnit", "ML"),
                // Fractional EACH packQuantity
                (ings, prods) -> ((ObjectNode) prods.at("/products/1")).put("packQuantity", 1.5),
                // Non-HTTPS or wrong-domain productUrl
                (ings, prods) -> ((ObjectNode) prods.at("/products/0")).put("productUrl", "http://www.tesco.ie/shop/en-IE/products/313164995"),
                (ings, prods) -> ((ObjectNode) prods.at("/products/0")).put("productUrl", "https://evil.example/shop/en-IE/products/313164995"),
                // Invalid verifiedOn date
                (ings, prods) -> ((ObjectNode) prods.at("/products/0")).put("verifiedOn", "not-a-date")
        );
    }

    @ParameterizedTest
    @MethodSource("invalidCatalogMutations")
    void rejectsInvalidCatalogJson(BiConsumer<ObjectNode, ObjectNode> mutation) throws Exception {
        ObjectNode ings = (ObjectNode) mapper.readTree("""
                {"ingredients":[
                  {"code":"salt","name":"Salt","form":null,"unit":"G","vegetarian":true,"vegan":true},
                  {"code":"egg-whole","name":"Eggs","form":"whole","unit":"EACH","vegetarian":true,"vegan":false}
                ]}
                """);
        ObjectNode prods = (ObjectNode) mapper.readTree("""
                {"retailers":[{"code":"tesco","name":"Tesco Ireland","websiteUrl":"https://www.tesco.ie"}],
                 "products":[
                   {"ingredientCode":"salt","retailerCode":"tesco","name":"Table Salt 750G",
                    "productUrl":"https://www.tesco.ie/shop/en-IE/products/313164995",
                    "packQuantity":750,"packUnit":"G","packLabel":"750 g","verifiedOn":"2026-11-24"},
                   {"ingredientCode":"egg-whole","retailerCode":"tesco","name":"Eggs Box Of 12",
                    "productUrl":"https://www.tesco.ie/shop/en-IE/products/260300783",
                    "packQuantity":12,"packUnit":"EACH","packLabel":"Box of 12","verifiedOn":"2026-11-24"}
                 ]}
                """);
        mutation.accept(ings, prods);
        assertThatThrownBy(() -> new CatalogLibrary(ings, prods)).isInstanceOf(IllegalStateException.class);
    }
}
