package ie.mealplanner.catalog;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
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
        assertThat(catalog.ingredients()).hasSizeGreaterThanOrEqualTo(200);
        assertThat(catalog.retailers()).hasSize(3);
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
    }

    static Stream<BiConsumer<ObjectNode, ObjectNode>> invalidCatalogMutations() {
        return Stream.of(
                // Duplicate ingredient code
                (ings, rets) -> ((ArrayNode) ings.get("ingredients")).add(ings.at("/ingredients/0").deepCopy()),
                // Blank ingredient name
                (ings, rets) -> ((ObjectNode) ings.at("/ingredients/0")).put("name", "   "),
                // Legacy "As sold" sentinel form rejected
                (ings, rets) -> ((ObjectNode) ings.at("/ingredients/0")).put("form", "As sold"),
                // Vegan cannot be non-vegetarian
                (ings, rets) -> ((ObjectNode) ings.at("/ingredients/0")).put("vegetarian", false).put("vegan", true),
                // Unsupported base unit
                (ings, rets) -> ((ObjectNode) ings.at("/ingredients/0")).put("unit", "KG"),
                // Duplicate retailer code
                (ings, rets) -> ((ArrayNode) rets.get("retailers")).add(rets.at("/retailers/0").deepCopy()),
                // Non-HTTPS retailer websiteUrl
                (ings, rets) -> ((ObjectNode) rets.at("/retailers/0")).put("websiteUrl", "http://www.tesco.ie"),
                // Unexpected query string on retailer websiteUrl
                (ings, rets) -> ((ObjectNode) rets.at("/retailers/0")).put("websiteUrl", "https://www.tesco.ie?foo=1")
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
        ObjectNode rets = (ObjectNode) mapper.readTree("""
                {"retailers":[{"code":"tesco","name":"Tesco Ireland","websiteUrl":"https://www.tesco.ie"}]}
                """);
        mutation.accept(ings, rets);
        assertThatThrownBy(() -> new CatalogLibrary(ings, rets)).isInstanceOf(IllegalStateException.class);
    }
}
