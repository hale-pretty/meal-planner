package ie.mealplanner.suggestions;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class SampleRecipeLibraryTest {
    private final SampleRecipeLibrary library = new SampleRecipeLibrary(new ObjectMapper());

    @Test void curatedRecipesUseUnifiedStructureAndThreeBaseUnits() {
        assertThat(library.all()).hasSizeGreaterThanOrEqualTo(7);
        assertThat(library.all()).extracting(MealSuggestionsResponse.Recipe::code).doesNotHaveDuplicates();
        assertThat(library.find("unknown-recipe")).isNull();

        var pho = library.find("vn-chicken-pho");
        assertThat(pho).isNotNull();
        assertThat(pho.nativeName()).isEqualTo("Phở gà");
        assertThat(pho.cuisine()).isEqualTo("vietnamese");
        assertThat(pho.servings()).isEqualTo(6);
        assertThat(pho.cookingTimeMinutes()).isEqualTo(75);
        assertThat(pho.sourceUrl()).isEqualTo("https://www.hungryhuy.com/chicken-pho-recipe/");
        assertThat(pho.dietLabels()).isEmpty();

        var eggs = library.find("us-scrambled-eggs");
        assertThat(eggs.dietLabels()).containsExactly("vegetarian");

        assertThat(library.all()).allSatisfy(recipe -> {
            assertThat(recipe.sourceUrl()).startsWith("https://");
            assertThat(recipe.ingredients()).isNotEmpty().allSatisfy(ingredient -> {
                assertThat(ingredient.quantity()).isPositive();
                assertThat(ingredient.unit()).isIn(Set.of("G", "ML", "EACH"));
            });
            assertThat(recipe.steps()).isNotEmpty();
        });
    }

    @Test void recipesEndpointsServeUnifiedRecipesAndReturnNotFoundForUnknownCodes() throws Exception {
        MockMvc http = MockMvcBuilders.standaloneSetup(new RecipesController(library)).build();
        http.perform(get("/api/v1/recipes"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(library.all().size()));
        http.perform(get("/api/v1/recipes/vn-chicken-pho"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Chicken pho"))
                .andExpect(jsonPath("$.servings").value(6))
                .andExpect(jsonPath("$.ingredients[0].unit").value("G"))
                .andExpect(jsonPath("$.steps[0].instruction").isNotEmpty());
        http.perform(get("/api/v1/recipes/does-not-exist")).andExpect(status().isNotFound());
    }
}
