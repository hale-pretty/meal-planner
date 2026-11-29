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
    private final Map<String, ShoppingRecipe> shopping;

    public SampleRecipeLibrary(ObjectMapper mapper) {
        var loaded = new LinkedHashMap<String, JsonNode>();
        var fingerprints = new LinkedHashMap<String, String>();
        var purchases = new LinkedHashMap<String, ShoppingRecipe>();
        var cards = new ArrayList<SampleRecipeSummary>();
        try {
            try (var stream = new ClassPathResource("shopping/recipes.json").getInputStream()) {
                for (var decision : mapper.readTree(stream).required("recipes")) {
                    if (fingerprints.put(decision.required("code").asText(), decision.required("sourceSha256").asText()) != null) {
                        throw new IOException("Duplicate shopping review");
                    }
                    if ("active".equals(decision.required("status").asText())) {
                        var projection = mapper.treeToValue(decision.required("shopping"), ShoppingRecipe.class);
                        if (purchases.put(decision.required("code").asText(), projection) != null
                                || !projection.code().equals(decision.required("code").asText()) || projection.ingredients().isEmpty()) {
                            throw new IOException("Invalid shopping projection");
                        }
                    }
                }
            }
            JsonNode manifest = read(mapper, "manifest.json");
            for (JsonNode entry : manifest.required("recipes")) {
                String path = entry.required("path").asText();
                if (!path.matches("records/[a-z0-9-]+\\.json")) throw new IOException("Invalid sample path");
                byte[] bytes;
                try (var stream = new ClassPathResource("recipes/" + path).getInputStream()) { bytes = stream.readAllBytes(); }
                JsonNode record = mapper.readTree(bytes);
                String code = record.required("id").asText();
                if (!code.equals(entry.required("id").asText()) || loaded.put(code, record) != null) {
                    throw new IOException("Invalid sample identity");
                }
                try {
                    String fingerprint = java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(bytes));
                    if (!fingerprint.equals(fingerprints.get(code))) throw new IOException("Source changed after shopping review");
                } catch (java.security.NoSuchAlgorithmException exception) { throw new IllegalStateException(exception); }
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
            if (loaded.size() != 90 || !loaded.keySet().equals(fingerprints.keySet()) || !loaded.keySet().containsAll(purchases.keySet())) throw new IOException("Expected the complete 90-recipe sample library");
        } catch (IOException | IllegalArgumentException exception) {
            throw new IllegalStateException("Could not load the packaged sample recipe library", exception);
        }
        shopping = Map.copyOf(purchases);
        records = Map.copyOf(loaded);
        summaries = cards.stream().filter(card -> shopping.containsKey(card.code())).sorted(Comparator.comparing(SampleRecipeSummary::name, String.CASE_INSENSITIVE_ORDER)).toList();
    }

    private static JsonNode read(ObjectMapper mapper, String path) throws IOException {
        try (var stream = new ClassPathResource("recipes/" + path).getInputStream()) {
            return mapper.readTree(stream);
        }
    }

    private static String nullableText(JsonNode value) { return value.isTextual() ? value.textValue() : null; }

    public List<SampleRecipeSummary> summaries() { return summaries; }

    public ShoppingRecipe shopping(String code) { return shopping.get(code); }

    public JsonNode find(String code) {
        JsonNode recipe = shopping.containsKey(code) ? records.get(code) : null;
        return recipe == null ? null : recipe.deepCopy();
    }
}
