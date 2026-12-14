package ie.mealplanner.catalog;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.URI;
import java.util.Collection;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;

/** Loads and validates unified in-memory canonical ingredients and supported retailers from catalog/*.json. */
@Service
public class CatalogLibrary {
    private static final Set<String> INGREDIENT_FIELDS =
            Set.of("code", "name", "form", "unit", "vegetarian", "vegan");
    private static final Set<String> RETAILER_FIELDS =
            Set.of("code", "name", "websiteUrl");

    private final List<Ingredient> sortedIngredients;
    private final Map<String, Ingredient> ingredientsByCode;
    private final List<Retailer> sortedRetailers;
    private final Map<String, Retailer> retailersByCode;

    @Autowired
    public CatalogLibrary(ObjectMapper mapper) {
        this(readResource(mapper, "catalog/ingredients.json"), readResource(mapper, "catalog/retailers.json"));
    }

    public CatalogLibrary(JsonNode ingredientsRoot, JsonNode retailersRoot) {
        this(parseIngredients(ingredientsRoot).values(), parseRetailers(retailersRoot).values());
    }

    public CatalogLibrary(Collection<Ingredient> ingredients, Collection<Retailer> retailers) {
        var ingMap = new LinkedHashMap<String, Ingredient>();
        for (Ingredient ingredient : ingredients) {
            if (ingMap.put(ingredient.code(), ingredient) != null) {
                throw new IllegalStateException("Duplicate ingredient code: " + ingredient.code());
            }
        }
        var retMap = new LinkedHashMap<String, Retailer>();
        for (Retailer retailer : retailers) {
            if (retMap.put(retailer.code(), retailer) != null) {
                throw new IllegalStateException("Duplicate retailer code: " + retailer.code());
            }
        }
        this.ingredientsByCode = Map.copyOf(ingMap);
        this.sortedIngredients = ingMap.values().stream()
                .sorted(Comparator.comparing(Ingredient::name, String.CASE_INSENSITIVE_ORDER)
                        .thenComparing(Ingredient::code))
                .toList();
        this.retailersByCode = Map.copyOf(retMap);
        this.sortedRetailers = retMap.values().stream()
                .sorted(Comparator.comparing(Retailer::name, String.CASE_INSENSITIVE_ORDER)
                        .thenComparing(Retailer::code))
                .toList();
    }

    private static JsonNode readResource(ObjectMapper mapper, String path) {
        try (var stream = new ClassPathResource(path).getInputStream()) {
            return mapper.readTree(stream);
        } catch (IOException exception) {
            throw new IllegalStateException("Could not load " + path, exception);
        }
    }

    private static Map<String, Ingredient> parseIngredients(JsonNode root) {
        require(root != null && root.isObject() && root.size() == 1 && root.has("ingredients")
                && root.get("ingredients").isArray() && !root.get("ingredients").isEmpty(),
                "Invalid catalog/ingredients.json root");
        var loaded = new LinkedHashMap<String, Ingredient>();
        for (JsonNode node : root.get("ingredients")) {
            requireFields(node, INGREDIENT_FIELDS, "ingredient");
            String code = requiredCode(node, "code", 100);
            require(!loaded.containsKey(code), "Duplicate ingredient code: " + code);
            String name = requiredText(node, "name", 120);
            JsonNode formNode = node.get("form");
            String form = null;
            if (!formNode.isNull()) {
                require(formNode.isTextual(), "Invalid form on ingredient " + code);
                form = formNode.textValue().strip();
                require(!form.isEmpty() && form.length() <= 100 && !"As sold".equalsIgnoreCase(form),
                        "Invalid form on ingredient " + code);
            }
            PackUnit unit = parseUnit(requiredText(node, "unit", 10), "ingredient " + code);
            JsonNode vegNode = node.get("vegetarian");
            JsonNode veganNode = node.get("vegan");
            require(vegNode.isBoolean() && veganNode.isBoolean(), "Invalid diet flags on " + code);
            boolean vegetarian = vegNode.booleanValue();
            boolean vegan = veganNode.booleanValue();
            require(!vegan || vegetarian, "Vegan ingredient must also be vegetarian: " + code);
            loaded.put(code, new Ingredient(code, name, form, unit, vegetarian, vegan));
        }
        return loaded;
    }

    private static Map<String, Retailer> parseRetailers(JsonNode root) {
        require(root != null && root.isObject() && root.size() == 1 && root.has("retailers")
                && root.get("retailers").isArray() && !root.get("retailers").isEmpty(),
                "Invalid catalog/retailers.json root");
        var loaded = new LinkedHashMap<String, Retailer>();
        for (JsonNode node : root.get("retailers")) {
            requireFields(node, RETAILER_FIELDS, "retailer");
            String code = requiredCode(node, "code", 100);
            require(!loaded.containsKey(code), "Duplicate retailer code: " + code);
            String name = requiredText(node, "name", 200);
            String websiteUrl = requiredText(node, "websiteUrl", 1000);
            URI uri = parseHttpsUri(websiteUrl, "retailer " + code);
            require(uri.getRawQuery() == null, "Unexpected query on retailer websiteUrl: " + code);
            loaded.put(code, new Retailer(code, name, websiteUrl));
        }
        return loaded;
    }

    private static URI parseHttpsUri(String value, String context) {
        final URI uri;
        try {
            uri = URI.create(value);
        } catch (IllegalArgumentException exception) {
            throw new IllegalStateException("Invalid URL on " + context, exception);
        }
        require("https".equals(uri.getScheme()) && uri.getHost() != null
                && uri.getUserInfo() == null && uri.getPort() == -1 && uri.getRawFragment() == null,
                "Unsafe URL on " + context);
        return uri;
    }

    private static PackUnit parseUnit(String value, String context) {
        try {
            return PackUnit.valueOf(value);
        } catch (IllegalArgumentException exception) {
            throw new IllegalStateException("Unsupported unit '" + value + "' on " + context, exception);
        }
    }

    private static void requireFields(JsonNode node, Set<String> expected, String kind) {
        require(node != null && node.isObject() && node.size() == expected.size(),
                "Unexpected field set on " + kind);
        for (String field : expected) {
            require(node.has(field), "Missing field '" + field + "' on " + kind);
        }
    }

    private static String requiredCode(JsonNode node, String field, int maxLength) {
        String value = requiredText(node, field, maxLength);
        require(value.matches("[a-z0-9-]+"), "Invalid code '" + value + "' in " + field);
        return value;
    }

    private static String requiredText(JsonNode node, String field, int maxLength) {
        JsonNode child = node.get(field);
        require(child != null && child.isTextual(), "Expected string in " + field);
        String text = child.textValue().strip();
        require(!text.isEmpty() && text.length() <= maxLength, "Invalid length in " + field);
        return text;
    }

    private static void require(boolean condition, String message) {
        if (!condition) {
            throw new IllegalStateException(message);
        }
    }

    public List<Ingredient> ingredients() { return sortedIngredients; }

    public Ingredient ingredient(String code) { return ingredientsByCode.get(code); }

    public Optional<Ingredient> findIngredient(String code) { return Optional.ofNullable(ingredientsByCode.get(code)); }

    public List<Retailer> retailers() { return sortedRetailers; }

    public Optional<Retailer> findRetailer(String code) { return Optional.ofNullable(retailersByCode.get(code)); }
}
