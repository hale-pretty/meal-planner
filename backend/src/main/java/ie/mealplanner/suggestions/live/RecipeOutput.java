package ie.mealplanner.suggestions.live;

import com.fasterxml.jackson.databind.JsonNode;
import ie.mealplanner.preferences.Cuisine;
import ie.mealplanner.preferences.PreferenceRequest;
import ie.mealplanner.suggestions.MealSuggestionsResponse;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import static ie.mealplanner.suggestions.live.GenerationFailure.Category.INVALID_OUTPUT;

/** The small schema subset below is enforced again in Java before business validation. */
final class RecipeOutput {
    private RecipeOutput() { }

    static Map<String, Object> schema(List<LiveSuggestionProvider.CatalogIngredient> catalog) {
        return object(Map.of("recipes", array(object(Map.of(
                "name", text(200), "description", text(1000),
                "cuisine", choice(java.util.Arrays.stream(Cuisine.values()).filter(c -> c != Cuisine.ANY).map(Cuisine::code).toList()),
                "mealType", choice(List.of("breakfast", "lunch", "dinner")),
                "servings", integer(1, 8), "cookingTimeMinutes", integer(1, 720),
                "ingredients", array(object(Map.of("code", choice(catalog.stream().map(i -> i.code()).toList()),
                        "quantity", Map.of("type", "number", "exclusiveMinimum", 0, "maximum", 100000),
                        "unit", choice(List.of("G", "KG", "ML", "L", "EACH")))), 1, 20),
                "steps", array(object(Map.of("number", integer(1, 20), "instruction", text(2000))), 1, 20)
        )), 3, 3)));
    }

    static MealSuggestionsResponse validate(JsonNode output, JsonNode schema, PreferenceRequest request,
            List<LiveSuggestionProvider.CatalogIngredient> catalog) {
        checkShape(output, schema);
        Map<String, LiveSuggestionProvider.CatalogIngredient> byCode = catalog.stream()
                .collect(Collectors.toMap(i -> i.code(), Function.identity()));
        List<MealSuggestionsResponse.Recipe> recipes = new ArrayList<>();
        Set<String> names = new HashSet<>();
        for (JsonNode recipe : output.get("recipes")) {
            require(names.add(recipe.get("name").asText().strip().toLowerCase(java.util.Locale.ROOT)));
            String cuisine = recipe.get("cuisine").asText();
            require(request.cuisine() == Cuisine.ANY || cuisine.equals(request.cuisine().code()));
            require(recipe.get("mealType").asText().equals(request.mealType().code()));
            require(recipe.get("servings").intValue() == request.servings());
            require(request.maxCookingTimeMinutes() == 0 || recipe.get("cookingTimeMinutes").intValue() <= request.maxCookingTimeMinutes());
            List<MealSuggestionsResponse.Ingredient> ingredients = new ArrayList<>();
            Set<String> codes = new HashSet<>();
            boolean vegetarian = true;
            boolean vegan = true;
            for (JsonNode ingredient : recipe.get("ingredients")) {
                String code = ingredient.get("code").asText();
                var identity = byCode.get(code);
                var policy = IngredientPolicy.forCode(code);
                require(identity != null && policy != null && codes.add(code));
                require(!request.excludedIngredientCodes().contains(code) && policy.permits(request.diet()));
                String unit = ingredient.get("unit").asText();
                require(policy.units().contains(unit));
                BigDecimal quantity = ingredient.get("quantity").decimalValue();
                require(!unit.equals("EACH") || quantity.stripTrailingZeros().scale() <= 0);
                vegetarian &= policy.vegetarian();
                vegan &= policy.vegan();
                ingredients.add(new MealSuggestionsResponse.Ingredient(code, identity.name(), identity.form(), quantity, unit));
            }
            List<MealSuggestionsResponse.Step> steps = new ArrayList<>();
            for (JsonNode step : recipe.get("steps")) {
                require(step.get("number").intValue() == steps.size() + 1);
                steps.add(new MealSuggestionsResponse.Step(steps.size() + 1, step.get("instruction").asText()));
            }
            List<String> labels = new ArrayList<>();
            if (vegetarian) labels.add("vegetarian");
            if (vegan) labels.add("vegan");
            recipes.add(new MealSuggestionsResponse.Recipe("live-" + UUID.randomUUID(), recipe.get("name").asText(),
                    recipe.get("description").asText(), cuisine, request.mealType().code(), request.servings(),
                    recipe.get("cookingTimeMinutes").intValue(), List.copyOf(labels), List.copyOf(ingredients), List.copyOf(steps)));
        }
        return new MealSuggestionsResponse("live", "Here are meal ideas that match your preferences.", List.copyOf(recipes));
    }

    private static void checkShape(JsonNode value, JsonNode schema) {
        require(value != null && !value.isNull());
        switch (schema.get("type").asText()) {
            case "object" -> {
                require(value.isObject() && value.size() == schema.get("properties").size());
                schema.get("properties").properties().forEach(field -> checkShape(value.get(field.getKey()), field.getValue()));
            }
            case "array" -> {
                require(value.isArray() && value.size() >= schema.get("minItems").intValue()
                        && value.size() <= schema.get("maxItems").intValue());
                value.forEach(item -> checkShape(item, schema.get("items")));
            }
            case "string" -> {
                require(value.isTextual() && !value.textValue().isBlank());
                if (schema.has("maxLength")) require(value.textValue().length() <= schema.get("maxLength").intValue());
                if (schema.has("enum")) {
                    boolean found = false;
                    for (JsonNode option : schema.get("enum")) found |= option.equals(value);
                    require(found);
                }
            }
            case "integer", "number" -> {
                require(value.isNumber());
                if (schema.get("type").asText().equals("integer")) require(value.isIntegralNumber());
                BigDecimal number = value.decimalValue();
                if (schema.has("minimum")) require(number.compareTo(schema.get("minimum").decimalValue()) >= 0);
                if (schema.has("exclusiveMinimum")) require(number.compareTo(schema.get("exclusiveMinimum").decimalValue()) > 0);
                require(number.compareTo(schema.get("maximum").decimalValue()) <= 0);
            }
            default -> throw new IllegalStateException("Unsupported recipe schema type");
        }
    }

    private static Map<String, Object> object(Map<String, Object> properties) {
        return Map.of("type", "object", "properties", properties, "required", properties.keySet().stream().sorted().toList(),
                "additionalProperties", false);
    }
    private static Map<String, Object> array(Map<String, Object> item, int min, int max) {
        return Map.of("type", "array", "items", item, "minItems", min, "maxItems", max);
    }
    private static Map<String, Object> text(int max) { return Map.of("type", "string", "minLength", 1, "maxLength", max); }
    private static Map<String, Object> choice(List<String> choices) { return Map.of("type", "string", "enum", choices); }
    private static Map<String, Object> integer(int min, int max) { return Map.of("type", "integer", "minimum", min, "maximum", max); }
    private static void require(boolean valid) { if (!valid) throw new GenerationFailure(INVALID_OUTPUT); }
}
