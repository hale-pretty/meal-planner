package ie.mealplanner.suggestions.live;

import ie.mealplanner.preferences.Diet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/** Reviewed policy for the seeded ingredient forms, not retailer products or allergy guarantees.
 * New codes require explicit classification before live generation can use them.
 */
public record IngredientPolicy(boolean vegetarian, boolean vegan, Set<String> units) {
    private static final Map<String, IngredientPolicy> POLICIES = policies();

    public boolean permits(Diet diet) {
        return diet == Diet.NONE || (diet == Diet.VEGETARIAN ? vegetarian : vegan);
    }

    public static IngredientPolicy forCode(String code) { return POLICIES.get(code); }

    private static Map<String, IngredientPolicy> policies() {
        Map<String, IngredientPolicy> result = new LinkedHashMap<>();
        add(result, true, true, Set.of("G", "KG"), "white-rice-dry", "wheat-pasta-dry", "rice-noodles-dry",
                "potato-fresh", "onion-fresh", "garlic-fresh", "carrot-fresh", "tomato-fresh", "tomato-canned",
                "chickpea-canned", "tofu-plain", "wheat-flour-plain", "rolled-oats", "spinach-fresh",
                "lemon-fresh", "ginger-fresh", "lettuce-fresh");
        add(result, true, true, Set.of("ML", "L"), "olive-oil", "soy-sauce", "coconut-milk");
        add(result, false, false, Set.of("G", "KG"), "chicken-breast-raw", "beef-mince-raw", "salmon-fillet-raw");
        add(result, false, false, Set.of("ML", "L"), "fish-sauce");
        add(result, true, false, Set.of("G", "KG"), "butter", "cheddar-cheese");
        add(result, true, false, Set.of("ML", "L"), "milk-whole");
        add(result, true, false, Set.of("EACH"), "egg-whole");
        return Map.copyOf(result);
    }

    private static void add(Map<String, IngredientPolicy> result, boolean vegetarian, boolean vegan,
            Set<String> units, String... codes) {
        for (String code : codes) result.put(code, new IngredientPolicy(vegetarian, vegan, units));
    }
}
