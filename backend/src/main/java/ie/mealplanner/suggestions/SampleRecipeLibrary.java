package ie.mealplanner.suggestions;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import ie.mealplanner.catalog.CatalogLibrary;
import ie.mealplanner.catalog.Ingredient;
import ie.mealplanner.preferences.Cuisine;
import ie.mealplanner.preferences.MealType;
import java.io.IOException;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;

/** Loads and validates unified curated recipes (using G, ML, EACH base units) from recipes/recipes.json. */
@Service
public class SampleRecipeLibrary {
    public record CuratedRecipe(
            String code,
            String name,
            String nativeName,
            String description,
            String cuisine,
            List<String> mealTypes,
            int servings,
            int cookingTimeMinutes,
            List<String> dietLabels,
            String sourceAuthor,
            String sourceUrl,
            String imageUrl,
            List<MealSuggestionsResponse.Ingredient> ingredients,
            List<MealSuggestionsResponse.Step> steps) {
        public MealSuggestionsResponse.Recipe toRecipe(String mealType) {
            return new MealSuggestionsResponse.Recipe(
                    code, name, nativeName, description, cuisine, mealType,
                    servings, cookingTimeMinutes, dietLabels, sourceAuthor, sourceUrl, imageUrl, ingredients, steps);
        }

        public MealSuggestionsResponse.Recipe toDefaultRecipe() {
            return toRecipe(mealTypes.getFirst());
        }
    }

    private final List<CuratedRecipe> curated;
    private final Map<String, CuratedRecipe> byCode;

    public SampleRecipeLibrary(ObjectMapper mapper) {
        this(mapper, new CatalogLibrary(mapper));
    }

    @Autowired
    public SampleRecipeLibrary(ObjectMapper mapper, CatalogLibrary catalog) {
        var loaded = new LinkedHashMap<String, CuratedRecipe>();
        try (var stream = new ClassPathResource("recipes/recipes.json").getInputStream()) {
            for (JsonNode node : mapper.readTree(stream).required("recipes")) {
                String code = node.required("code").asText().strip();
                if (!code.matches("[a-z0-9-]+") || loaded.containsKey(code)) {
                    throw new IOException("Invalid or duplicate recipe code: " + code);
                }
                String cuisine = node.required("cuisine").asText().strip().toLowerCase(Locale.ROOT);
                Cuisine parsedCuisine = Cuisine.fromCode(cuisine);
                if (parsedCuisine == null || parsedCuisine == Cuisine.ANY) {
                    throw new IOException("Unsupported cuisine on " + code + ": " + cuisine);
                }
                var mealTypes = new ArrayList<String>();
                for (JsonNode meal : node.required("mealTypes")) {
                    String mealCode = meal.asText().strip().toLowerCase(Locale.ROOT);
                    if (MealType.fromCode(mealCode) == null) {
                        throw new IOException("Unsupported mealType on " + code + ": " + mealCode);
                    }
                    mealTypes.add(mealCode);
                }
                if (mealTypes.isEmpty()) {
                    throw new IOException("Empty mealTypes on " + code);
                }
                int servings = node.required("servings").intValue();
                int time = node.required("cookingTimeMinutes").intValue();
                if (servings < 1 || servings > 8 || time < 1) {
                    throw new IOException("Invalid servings or cookingTimeMinutes on " + code);
                }

                var ingredients = new ArrayList<MealSuggestionsResponse.Ingredient>();
                Set<String> seenCodes = new HashSet<>();
                boolean vegetarian = true;
                boolean vegan = true;
                for (JsonNode item : node.required("ingredients")) {
                    String ingCode = item.required("code").asText().strip();
                    Ingredient canonical = catalog.ingredient(ingCode);
                    if (canonical == null || !seenCodes.add(ingCode)) {
                        throw new IOException("Unknown or duplicate ingredient " + ingCode + " on " + code);
                    }
                    String unit = item.required("unit").asText().strip();
                    BigDecimal quantity = item.required("quantity").decimalValue();
                    if (quantity.compareTo(BigDecimal.ZERO) <= 0 || !canonical.unit().name().equals(unit)
                            || ("EACH".equals(unit) && quantity.stripTrailingZeros().scale() > 0)) {
                        throw new IOException("Invalid quantity or unit for " + ingCode + " on " + code);
                    }
                    vegetarian &= canonical.vegetarian();
                    vegan &= canonical.vegan();
                    ingredients.add(new MealSuggestionsResponse.Ingredient(
                            ingCode, canonical.name(), canonical.form(), quantity, unit, nullableText(item.path("note"))));
                }
                if (ingredients.isEmpty()) {
                    throw new IOException("Recipe has no ingredients: " + code);
                }

                var steps = new ArrayList<MealSuggestionsResponse.Step>();
                for (JsonNode step : node.required("steps")) {
                    int number = step.required("number").intValue();
                    String instruction = step.required("instruction").asText().strip();
                    if (number != steps.size() + 1 || instruction.isEmpty()) {
                        throw new IOException("Invalid step numbering on " + code);
                    }
                    steps.add(new MealSuggestionsResponse.Step(number, instruction));
                }
                if (steps.isEmpty()) {
                    throw new IOException("Recipe has no steps: " + code);
                }

                var dietLabels = new ArrayList<String>();
                if (vegetarian) dietLabels.add("vegetarian");
                if (vegan) dietLabels.add("vegan");

                String sourceUrl = nullableText(node.path("sourceUrl"));
                if (sourceUrl != null && !sourceUrl.startsWith("https://")) {
                    throw new IOException("Unsafe sourceUrl on " + code);
                }
                String imageUrl = nullableText(node.path("imageUrl"));
                if (imageUrl != null && !imageUrl.startsWith("https://")) {
                    throw new IOException("Unsafe imageUrl on " + code);
                }

                loaded.put(code, new CuratedRecipe(
                        code,
                        node.required("name").asText().strip(),
                        nullableText(node.path("nativeName")),
                        node.required("description").asText().strip(),
                        cuisine,
                        List.copyOf(mealTypes),
                        servings,
                        time,
                        List.copyOf(dietLabels),
                        nullableText(node.path("sourceAuthor")),
                        sourceUrl,
                        imageUrl,
                        List.copyOf(ingredients),
                        List.copyOf(steps)));
            }
        } catch (IOException | IllegalArgumentException exception) {
            throw new IllegalStateException("Could not load unified recipes/recipes.json", exception);
        }
        curated = loaded.values().stream()
                .sorted(Comparator.comparing(CuratedRecipe::name, String.CASE_INSENSITIVE_ORDER))
                .toList();
        var index = new LinkedHashMap<String, CuratedRecipe>();
        curated.forEach(r -> index.put(r.code(), r));
        byCode = Map.copyOf(index);
    }

    private static String nullableText(JsonNode value) {
        return value.isTextual() && !value.textValue().isBlank() ? value.textValue().strip() : null;
    }

    public List<CuratedRecipe> curated() { return curated; }

    public List<MealSuggestionsResponse.Recipe> all() {
        return curated.stream().map(CuratedRecipe::toDefaultRecipe).toList();
    }

    public MealSuggestionsResponse.Recipe find(String code) {
        CuratedRecipe recipe = byCode.get(code);
        return recipe == null ? null : recipe.toDefaultRecipe();
    }
}
