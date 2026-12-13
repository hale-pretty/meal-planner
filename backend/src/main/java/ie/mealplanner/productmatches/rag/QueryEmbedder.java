package ie.mealplanner.productmatches.rag;

import ie.mealplanner.catalog.Ingredient;
import java.util.Locale;

public interface QueryEmbedder {
    float[] embed(String text);

    default float[] embedIngredient(Ingredient ingredient) {
        String formPrefix = (ingredient.form() != null
                && !ingredient.name().toLowerCase(Locale.ROOT).contains(ingredient.form().toLowerCase(Locale.ROOT)))
                ? ingredient.form() + " "
                : "";
        String dietTag = ingredient.vegan() ? " (vegan / plant-based)" : "";
        return embed("Represent this sentence for searching relevant passages: Grocery cooking ingredient "
                + formPrefix + ingredient.name() + dietTag);
    }
}
