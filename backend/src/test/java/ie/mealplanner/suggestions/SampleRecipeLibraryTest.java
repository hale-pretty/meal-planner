package ie.mealplanner.suggestions;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Map;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class SampleRecipeLibraryTest {
    private final SampleRecipeLibrary library = new SampleRecipeLibrary(new ObjectMapper());

    @Test void packagedLibraryHasAllCountriesAndOriginalSourceFacts() {
        assertThat(library.summaries()).hasSize(90);
        assertThat(library.summaries().stream().map(SampleRecipeSummary::code)).doesNotHaveDuplicates();
        Map<String, Long> countries = library.summaries().stream()
                .collect(Collectors.groupingBy(SampleRecipeSummary::countryCode, Collectors.counting()));
        assertThat(countries).containsEntry("US", 20L).containsEntry("IE", 10L).containsEntry("VN", 40L);
        assertThat(countries).hasSize(13);
        assertThat(countries.entrySet().stream().filter(e -> !java.util.Set.of("US", "IE", "VN").contains(e.getKey())))
                .allSatisfy(e -> assertThat(e.getValue()).isEqualTo(2L));
        var pho = library.find("vn-chicken-pho");
        assertThat(pho.path("native_name").asText()).isEqualTo("Phở gà");
        assertThat(pho.path("times").path("total").path("minutes").asInt()).isEqualTo(75);
        assertThat(pho.path("source").path("url").asText()).isEqualTo("https://www.hungryhuy.com/chicken-pho-recipe/");
        assertThat(pho.path("review").path("human_status").asText()).isEqualTo("pending");
        assertThat(pho.path("review").path("cooking_tested").asBoolean()).isFalse();
        assertThat(library.summaries()).anySatisfy(r -> assertThat(r.totalTimeMinutes()).isNull());
        assertThat(library.summaries()).anySatisfy(r -> assertThat(r.originalYield()).isEqualTo("Yield not stated"));
        assertThat(library.summaries()).allSatisfy(r -> assertThat(r.sourceUrl()).startsWith("https://"));
    }

    @Test void detailEndpointsWorkWithoutDatabaseAndReturnNotFoundForUnknownCodes() throws Exception {
        MockMvc http = MockMvcBuilders.standaloneSetup(new SampleRecipesController(library)).build();
        http.perform(get("/api/v1/sample-recipes")).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(90));
        http.perform(get("/api/v1/sample-recipes/vn-chicken-pho")).andExpect(status().isOk())
                .andExpect(jsonPath("$.ingredient_groups[0].ingredients[0].source_text").value("2 medium white or yellow onions"))
                .andExpect(jsonPath("$.instructions[0].text").isNotEmpty());
        http.perform(get("/api/v1/sample-recipes/does-not-exist")).andExpect(status().isNotFound());
    }

    @Test void callerCannotMutateCachedSourceRecord() {
        ((com.fasterxml.jackson.databind.node.ObjectNode) library.find("vn-chicken-pho")).put("name", "changed");
        assertThat(library.find("vn-chicken-pho").path("name").asText()).isEqualTo("Chicken pho");
    }
}
