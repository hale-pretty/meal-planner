package ie.mealplanner.catalog;

import ie.mealplanner.preferences.Diet;

public record Ingredient(String code, String name, String form, PackUnit unit, boolean vegetarian, boolean vegan) {
    public boolean permits(Diet diet) {
        return diet == Diet.NONE || (diet == Diet.VEGETARIAN ? vegetarian : vegan);
    }
}
