package ie.mealplanner.suggestions;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/sample-recipes")
public class SampleRecipesController {
    private final SampleRecipeLibrary library;

    public SampleRecipesController(SampleRecipeLibrary library) { this.library = library; }

    @GetMapping
    public List<SampleRecipeSummary> list() { return library.summaries(); }

    @GetMapping("/{code}/shopping")
    public ResponseEntity<ShoppingRecipe> shopping(@PathVariable String code) {
        var recipe = library.shopping(code);
        return recipe == null ? ResponseEntity.notFound().build() : ResponseEntity.ok(recipe);
    }

    @GetMapping("/{code}")
    public ResponseEntity<JsonNode> detail(@PathVariable String code) {
        JsonNode recipe = library.find(code);
        return recipe == null ? ResponseEntity.notFound().build() : ResponseEntity.ok(recipe);
    }
}
