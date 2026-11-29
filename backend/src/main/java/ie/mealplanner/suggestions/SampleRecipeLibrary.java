package ie.mealplanner.suggestions;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;

/** Loads active reviewed sample recipes and their shopping projections from classpath JSON. */
@Service
public class SampleRecipeLibrary {
    private final Map<String, JsonNode> records;
    private final List<SampleRecipeSummary> summaries;
    private final Map<String, ShoppingRecipe> shopping;

    public SampleRecipeLibrary(ObjectMapper mapper) {
        var loaded = new LinkedHashMap<String, JsonNode>();
        var purchases = new LinkedHashMap<String, ShoppingRecipe>();
        var cards = new ArrayList<SampleRecipeSummary>();
        try (var stream = new ClassPathResource("shopping/recipes.json").getInputStream()) {
            for (var item : mapper.readTree(stream).required("recipes")) {
                var projection = mapper.treeToValue(item, ShoppingRecipe.class);
                String code = projection.code();
                if (!code.matches("[a-z0-9-]+") || projection.ingredients().isEmpty()
                        || purchases.put(code, projection) != null) {
                    throw new IOException("Invalid shopping projection: " + code);
                }
                JsonNode record;
                try (var recordStream = new ClassPathResource("recipes/records/" + code + ".json").getInputStream()) {
                    record = mapper.readTree(recordStream);
                }
                if (!code.equals(record.required("id").asText())) {
                    throw new IOException("Sample identity mismatch: " + code);
                }
                loaded.put(code, record);
                JsonNode yield = record.path("original_yield").path("source_value");
                String yieldText = yield.isArray() ? yield.get(yield.size() - 1).asText()
                        : yield.isNull() || yield.isMissingNode() ? "Yield not stated" : yield.asText();
                JsonNode time = record.path("times").path("total").path("minutes");
                var meals = new ArrayList<String>();
                record.required("meal_types").forEach(meal -> meals.add(meal.asText()));
                cards.add(new SampleRecipeSummary(code, record.required("name").asText(),
                        nullableText(record.path("native_name")), record.required("cuisine").asText(),
                        record.required("country_code").asText(), record.required("collection").asText(),
                        nullableText(record.path("region")), List.copyOf(meals),
                        time.isNumber() ? time.intValue() : null, yieldText,
                        record.path("source").required("author").asText(),
                        record.path("source").required("url").asText()));
            }
        } catch (IOException | IllegalArgumentException exception) {
            throw new IllegalStateException("Could not load packaged sample recipes", exception);
        }
        shopping = Map.copyOf(purchases);
        records = Map.copyOf(loaded);
        summaries = cards.stream()
                .sorted(Comparator.comparing(SampleRecipeSummary::name, String.CASE_INSENSITIVE_ORDER))
                .toList();
    }

    private static String nullableText(JsonNode value) {
        return value.isTextual() ? value.textValue() : null;
    }

    public List<SampleRecipeSummary> summaries() { return summaries; }

    public ShoppingRecipe shopping(String code) { return shopping.get(code); }

    public JsonNode find(String code) {
        JsonNode recipe = records.get(code);
        return recipe == null ? null : recipe.deepCopy();
    }
}
