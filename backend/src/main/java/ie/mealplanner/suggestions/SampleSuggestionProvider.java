package ie.mealplanner.suggestions;

import ie.mealplanner.preferences.Cuisine;
import ie.mealplanner.preferences.PreferenceRequest;
import ie.mealplanner.suggestions.live.IngredientPolicy;
import java.text.Normalizer;
import java.util.Locale;
import org.springframework.stereotype.Service;

@Service
public class SampleSuggestionProvider implements SuggestionProvider {
    private final SampleRecipeLibrary library;

    public SampleSuggestionProvider(SampleRecipeLibrary library) {
        this.library = library;
    }

    @Override
    public MealSuggestionsResponse suggest(PreferenceRequest request) {
        String query = normalize(request.dishName() == null ? "" : request.dishName());
        var matches = library.curated().stream()
                .filter(r -> r.ingredients().stream().allMatch(i ->
                        !request.excludedIngredientCodes().contains(i.code())
                        && IngredientPolicy.forCode(i.code()) != null
                        && IngredientPolicy.forCode(i.code()).permits(request.diet())))
                .filter(r -> request.cuisine() == Cuisine.ANY || r.cuisine().equals(request.cuisine().code()))
                .filter(r -> r.mealTypes().contains(request.mealType().code()))
                .filter(r -> request.maxCookingTimeMinutes() == 0 || r.cookingTimeMinutes() <= request.maxCookingTimeMinutes())
                .filter(r -> normalize(r.name() + " " + (r.nativeName() == null ? "" : r.nativeName())).contains(query))
                .map(r -> r.toRecipe(request.mealType().code()))
                .toList();
        return new MealSuggestionsResponse("sample", matches.isEmpty()
                ? "No sample recipes match these choices. Try another dish name, cuisine or meal type, or allow more cooking time."
                : "Sample recipes matching your choices. Open a dish to adjust servings and create your shopping list.",
                matches);
    }

    private static String normalize(String value) {
        return Normalizer.normalize(value.strip(), Normalizer.Form.NFD).replaceAll("\\p{M}", "")
                .replace('đ', 'd').replace('Đ', 'D').toLowerCase(Locale.ROOT);
    }
}
