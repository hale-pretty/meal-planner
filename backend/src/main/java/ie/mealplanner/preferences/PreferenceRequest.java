package ie.mealplanner.preferences;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.Collections;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;

/** Exclusions are unwanted ingredients; owned groceries belong to the later checklist. */
public record PreferenceRequest(
        @NotNull(message = "Choose a cuisine") Cuisine cuisine,
        @NotNull(message = "Choose a meal type") MealType mealType,
        @NotNull(message = "Enter servings") @Min(value = PreferenceChoices.MIN_SERVINGS, message = "Servings must be between 1 and 8")
        @Max(value = PreferenceChoices.MAX_SERVINGS, message = "Servings must be between 1 and 8") Integer servings,
        @NotNull(message = "Choose a cooking time") Integer maxCookingTimeMinutes,
        @NotNull(message = "Choose a diet") Diet diet,
        @NotNull(message = "Provide ingredient exclusions") List<@NotBlank(message = "Choose an ingredient code") String> excludedIngredientCodes,
        String retailerCode,
        @Size(max = 120, message = "Dish name must be 120 characters or fewer") String dishName) {
    public PreferenceRequest(Cuisine cuisine, MealType mealType, Integer servings, Integer maxCookingTimeMinutes,
            Diet diet, List<String> excludedIngredientCodes, String retailerCode) {
        this(cuisine, mealType, servings, maxCookingTimeMinutes, diet, excludedIngredientCodes, retailerCode, null);
    }
    public PreferenceRequest {
        dishName = dishName == null ? null : dishName.strip();
        if (excludedIngredientCodes != null) {
            excludedIngredientCodes = Collections.unmodifiableList(new ArrayList<>(new LinkedHashSet<>(excludedIngredientCodes)));
        }
    }
}
