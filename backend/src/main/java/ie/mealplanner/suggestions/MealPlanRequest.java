package ie.mealplanner.suggestions;

import ie.mealplanner.preferences.Cuisine;
import ie.mealplanner.preferences.Diet;
import ie.mealplanner.preferences.MealType;
import ie.mealplanner.preferences.PreferenceRequest;
import java.util.List;

/** Request payload for building a curated multi-day meal plan. */
public record MealPlanRequest(
        Cuisine cuisine,
        List<Cuisine> cuisines,
        Integer servings,
        Integer maxCookingTimeMinutes,
        Diet diet,
        List<String> excludedIngredientCodes,
        Integer days,
        Integer mealsPerDay) {
    PreferenceRequest toPreferenceRequest() {
        return new PreferenceRequest(
                cuisine,
                MealType.DINNER,
                servings,
                maxCookingTimeMinutes,
                diet,
                excludedIngredientCodes,
                null,
                null);
    }
}
