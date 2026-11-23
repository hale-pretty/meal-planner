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

/** Packaged source recipes; no inferred conversions, dietary guarantees or approvals. */
@Service
public class SampleRecipeLibrary {
    private final Map<String, JsonNode> records;
    private final List<SampleRecipeSummary> summaries;

    public SampleRecipeLibrary(ObjectMapper mapper) {
        var loaded = new LinkedHashMap<String, JsonNode>();
        var cards = new ArrayList<SampleRecipeSummary>();
        try {
            JsonNode manifest = read(mapper, "manifest.json");
            for (JsonNode entry : manifest.required("recipes")) {
                String path = entry.required("path").asText();
                if (!path.matches("records/[a-z0-9-]+\\.json")) throw new IOException("Invalid sample path");
                JsonNode record = read(mapper, path);
                String code = record.required("id").asText();
                if (!code.equals(entry.required("id").asText()) || loaded.put(code, record) != null) {
                    throw new IOException("Invalid sample identity");
                }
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
            if (loaded.size() != 90) throw new IOException("Expected the complete 90-recipe sample library");
        } catch (IOException | IllegalArgumentException exception) {
            throw new IllegalStateException("Could not load the packaged sample recipe library", exception);
        }
        records = Map.copyOf(loaded);
        summaries = cards.stream().sorted(Comparator.comparing(SampleRecipeSummary::name, String.CASE_INSENSITIVE_ORDER)).toList();
    }

    private static JsonNode read(ObjectMapper mapper, String path) throws IOException {
        try (var stream = new ClassPathResource("recipes/" + path).getInputStream()) {
            return mapper.readTree(stream);
        }
    }

    private static String nullableText(JsonNode value) { return value.isTextual() ? value.textValue() : null; }

    public List<SampleRecipeSummary> summaries() { return summaries; }

    public JsonNode find(String code) {
        JsonNode recipe = records.get(code);
        return recipe == null ? null : recipe.deepCopy();
    }
}
