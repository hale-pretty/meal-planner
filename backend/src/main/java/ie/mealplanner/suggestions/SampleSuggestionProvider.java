package ie.mealplanner.suggestions;

import ie.mealplanner.preferences.PreferenceRequest;
import ie.mealplanner.preferences.Cuisine;
import ie.mealplanner.preferences.Diet;
import java.text.Normalizer;
import java.util.Locale;
import java.util.List;
import org.springframework.stereotype.Service;

@Service
public class SampleSuggestionProvider implements SuggestionProvider {
    private final SampleRecipeLibrary library;

    public SampleSuggestionProvider(SampleRecipeLibrary library) { this.library = library; }

    @Override
    public MealSuggestionsResponse suggest(PreferenceRequest request) {
        // Unclassified source ingredients cannot establish dietary/exclusion compatibility.
        if (request.diet() != Diet.NONE || !request.excludedIngredientCodes().isEmpty()) {
            return new MealSuggestionsResponse("sample",
                    "Sample recipes haven’t been verified for diets or ingredient exclusions. "
                    + "Choose Diet: None and clear exclusions to view samples, or use AI meal ideas for these preferences.",
                    List.of(), List.of());
        }
        String query = normalize(request.dishName() == null ? "" : request.dishName());
        var matches = library.summaries().stream()
                .filter(r -> request.cuisine() == Cuisine.ANY || r.cuisine().equalsIgnoreCase(request.cuisine().code()))
                .filter(r -> r.mealTypes().contains(request.mealType().code()))
                .filter(r -> request.maxCookingTimeMinutes() == 0
                        || (r.totalTimeMinutes() != null && r.totalTimeMinutes() <= request.maxCookingTimeMinutes()))
                .filter(r -> normalize(r.name() + " " + (r.nativeName() == null ? "" : r.nativeName())).contains(query))
                .toList();
        return new MealSuggestionsResponse("sample", matches.isEmpty()
                ? "No sample recipes match these choices. Try another dish name, cuisine or meal type, or allow more cooking time."
                : "Sample recipes matching your choices. Quantities follow the original recipe, rather than your selected servings.",
                List.of(), matches);
    }

    private static String normalize(String value) {
        return Normalizer.normalize(value.strip(), Normalizer.Form.NFD).replaceAll("\\p{M}", "")
                .replace('đ', 'd').replace('Đ', 'D').toLowerCase(Locale.ROOT);
    }
}
