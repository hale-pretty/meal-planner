package ie.mealplanner.suggestions;

import java.math.BigDecimal;
import java.util.List;

public record MealSuggestionsResponse(String generationMode, String message, List<Recipe> recipes) {
    public record Recipe(
            String code,
            String name,
            String nativeName,
            String description,
            String cuisine,
            String mealType,
            int servings,
            int cookingTimeMinutes,
            List<String> dietLabels,
            String sourceAuthor,
            String sourceUrl,
            String imageUrl,
            List<Ingredient> ingredients,
            List<Step> steps) {
        public Recipe(String code, String name, String nativeName, String description, String cuisine, String mealType,
                int servings, int cookingTimeMinutes, List<String> dietLabels, String sourceAuthor, String sourceUrl,
                List<Ingredient> ingredients, List<Step> steps) {
            this(code, name, nativeName, description, cuisine, mealType, servings, cookingTimeMinutes, dietLabels,
                    sourceAuthor, sourceUrl, null, ingredients, steps);
        }

        public Recipe(String code, String name, String description, String cuisine, String mealType,
                int servings, int cookingTimeMinutes, List<String> dietLabels, List<Ingredient> ingredients,
                List<Step> steps) {
            this(code, name, null, description, cuisine, mealType, servings, cookingTimeMinutes, dietLabels,
                    null, null, null, ingredients, steps);
        }
    }

    public record Ingredient(String code, String name, String form, BigDecimal quantity, String unit, String note) {
        public Ingredient(String code, String name, String form, BigDecimal quantity, String unit) {
            this(code, name, form, quantity, unit, null);
        }
    }

    public record Step(int number, String instruction) { }
}
