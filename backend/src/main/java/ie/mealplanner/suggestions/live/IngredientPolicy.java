package ie.mealplanner.suggestions.live;

import com.fasterxml.jackson.databind.ObjectMapper;
import ie.mealplanner.preferences.Diet;
import java.io.IOException;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import org.springframework.core.io.ClassPathResource;

/** Single-source ingredient metadata, diet flags, and allowed base units (G, ML, EACH). */
public record IngredientPolicy(String name, String form, boolean vegetarian, boolean vegan, Set<String> units) {
    private static final Map<String, IngredientPolicy> POLICIES = loadPolicies();

    public boolean permits(Diet diet) {
        return diet == Diet.NONE || (diet == Diet.VEGETARIAN ? vegetarian : vegan);
    }

    public static IngredientPolicy forCode(String code) {
        return POLICIES.get(code);
    }

    private static Map<String, IngredientPolicy> loadPolicies() {
        Map<String, IngredientPolicy> result = new LinkedHashMap<>();
        try (var stream = new ClassPathResource("shopping/ingredients.json").getInputStream()) {
            var root = new ObjectMapper().readTree(stream);
            for (var item : root.required("ingredients")) {
                var units = new HashSet<String>();
                item.required("units").forEach(unit -> units.add(unit.asText()));
                result.put(item.required("code").asText(), new IngredientPolicy(
                        item.required("name").asText(),
                        item.required("form").asText(),
                        item.path("vegetarian").asBoolean(false),
                        item.path("vegan").asBoolean(false),
                        Set.copyOf(units)));
            }
        } catch (IOException exception) {
            throw new IllegalStateException("Could not load ingredient policies", exception);
        }
        return Map.copyOf(result);
    }
}
