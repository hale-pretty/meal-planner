package ie.mealplanner.suggestions;

import java.util.List;

/** Multi-day curated meal plan schedule and swap alternatives. */
public record MealPlanResponse(
        String generationMode,
        String message,
        int days,
        int mealsPerDay,
        List<Slot> slots,
        List<MealSuggestionsResponse.Recipe> alternatives) {
    public record Slot(int day, String mealType, MealSuggestionsResponse.Recipe recipe) { }
}
