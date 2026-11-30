package ie.mealplanner.options;

import ie.mealplanner.catalog.CatalogLibrary;
import ie.mealplanner.preferences.*;
import ie.mealplanner.suggestions.MealSuggestionsService;
import java.util.Arrays;
import org.springframework.stereotype.Service;

@Service
public class OptionsService {
    private final CatalogLibrary catalog;
    private final MealSuggestionsService suggestions;

    public OptionsService(CatalogLibrary catalog, MealSuggestionsService suggestions) {
        this.catalog = catalog;
        this.suggestions = suggestions;
    }

    public OptionsResponse options() {
        return new OptionsResponse(
                Arrays.stream(Cuisine.values()).map(v -> new OptionsResponse.Choice(v.code(), v.label())).toList(),
                Arrays.stream(MealType.values()).map(v -> new OptionsResponse.Choice(v.code(), v.label())).toList(),
                Arrays.stream(Diet.values()).map(v -> new OptionsResponse.Choice(v.code(), v.label())).toList(),
                new OptionsResponse.Servings(PreferenceChoices.MIN_SERVINGS, PreferenceChoices.MAX_SERVINGS),
                PreferenceChoices.COOKING_TIMES,
                catalog.ingredients().stream()
                        .map(v -> new OptionsResponse.IngredientOption(v.code(), v.name(), v.form()))
                        .toList(),
                catalog.retailers().stream()
                        .map(v -> new OptionsResponse.RetailerOption(v.code(), v.name()))
                        .toList(),
                suggestions.defaultMode(),
                PreferenceChoices.defaults());
    }
}
