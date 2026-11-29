package ie.mealplanner.suggestions;

import java.math.BigDecimal;
import java.util.List;

/** Reviewed purchases for a source recipe; null quantities require a pack confirmation. */
public record ShoppingRecipe(String kind, String code, String name, Integer servings, String originalYield,
        List<Item> ingredients, List<String> notes) {
    public record Item(String code, String name, String form, BigDecimal quantity, String unit,
            String sourceText, String sourceRef, String quantityNote) { }
}
