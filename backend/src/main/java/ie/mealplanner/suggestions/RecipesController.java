package ie.mealplanner.suggestions;

import java.util.List;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/recipes")
public class RecipesController {
    private final SampleRecipeLibrary library;

    public RecipesController(SampleRecipeLibrary library) {
        this.library = library;
    }

    @GetMapping
    public List<MealSuggestionsResponse.Recipe> list() {
        return library.all();
    }

    @GetMapping("/{code}")
    public ResponseEntity<MealSuggestionsResponse.Recipe> detail(@PathVariable String code) {
        var recipe = library.find(code);
        return recipe == null ? ResponseEntity.notFound().build() : ResponseEntity.ok(recipe);
    }
}
