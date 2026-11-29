package ie.mealplanner.options;

import ie.mealplanner.catalog.IngredientRepository;
import ie.mealplanner.catalog.RetailerRepository;
import ie.mealplanner.preferences.*;
import ie.mealplanner.suggestions.MealSuggestionsService;
import java.util.Arrays;
import java.util.Comparator;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class OptionsService {
    private final IngredientRepository ingredients;
    private final RetailerRepository retailers;
    private final MealSuggestionsService suggestions;

    public OptionsService(IngredientRepository ingredients, RetailerRepository retailers,
            MealSuggestionsService suggestions) {
        this.ingredients = ingredients;
        this.retailers = retailers;
        this.suggestions = suggestions;
    }

    @Transactional(readOnly = true)
    public OptionsResponse options() {
        return new OptionsResponse(
                Arrays.stream(Cuisine.values()).map(v -> new OptionsResponse.Choice(v.code(), v.label())).toList(),
                Arrays.stream(MealType.values()).map(v -> new OptionsResponse.Choice(v.code(), v.label())).toList(),
                Arrays.stream(Diet.values()).map(v -> new OptionsResponse.Choice(v.code(), v.label())).toList(),
                new OptionsResponse.Servings(PreferenceChoices.MIN_SERVINGS, PreferenceChoices.MAX_SERVINGS),
                PreferenceChoices.COOKING_TIMES,
                ingredients.findAllByOrderByNameAscCodeAsc().stream()
                        .map(v -> new OptionsResponse.IngredientOption(v.getCode(), v.getName(), v.getForm()))
                        .sorted(Comparator.comparing(OptionsResponse.IngredientOption::name, String.CASE_INSENSITIVE_ORDER)
                                .thenComparing(OptionsResponse.IngredientOption::code)).toList(),
                retailers.findAllByOrderByNameAscCodeAsc().stream()
                        .map(v -> new OptionsResponse.RetailerOption(v.getCode(), v.getName()))
                        .sorted(Comparator.comparing(OptionsResponse.RetailerOption::name, String.CASE_INSENSITIVE_ORDER)
                                .thenComparing(OptionsResponse.RetailerOption::code)).toList(),
                suggestions.defaultMode(),
                PreferenceChoices.defaults());
    }
}
