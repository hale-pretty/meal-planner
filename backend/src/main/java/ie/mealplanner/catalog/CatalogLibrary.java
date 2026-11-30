package ie.mealplanner.catalog;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.URI;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;

/** Loads and validates unified in-memory ingredients, retailers, and products from catalog/*.json. */
@Service
public class CatalogLibrary {
    private static final Set<String> INGREDIENT_FIELDS =
            Set.of("code", "name", "form", "unit", "vegetarian", "vegan");
    private static final Set<String> RETAILER_FIELDS =
            Set.of("code", "name", "websiteUrl");
    private static final Set<String> PRODUCT_FIELDS = Set.of(
            "ingredientCode", "retailerCode", "name", "productUrl",
            "packQuantity", "packUnit", "packLabel", "verifiedOn");

    private final List<Ingredient> sortedIngredients;
    private final Map<String, Ingredient> ingredientsByCode;
    private final List<Retailer> sortedRetailers;
    private final Map<String, Retailer> retailersByCode;
    private final List<Product> products;
    private final Map<String, List<Product>> productsByIngredient;
    private final Set<String> coveredCodes;

    @Autowired
    public CatalogLibrary(ObjectMapper mapper) {
        this(readResource(mapper, "catalog/ingredients.json"), readResource(mapper, "catalog/products.json"));
    }

    public CatalogLibrary(JsonNode ingredientsRoot, JsonNode productsRoot) {
        this(parseIngredients(ingredientsRoot), parseRetailers(productsRoot), productsRoot);
    }

    private CatalogLibrary(Map<String, Ingredient> ingredients, Map<String, Retailer> retailers, JsonNode productsRoot) {
        this(ingredients.values(), retailers.values(), parseProducts(productsRoot, ingredients, retailers));
    }

    public CatalogLibrary(Collection<Ingredient> ingredients, Collection<Retailer> retailers, Collection<Product> products) {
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

        var orderedProducts = List.copyOf(products);
        this.products = orderedProducts;
        var byIng = new LinkedHashMap<String, List<Product>>();
        var covered = new LinkedHashSet<String>();
        for (Product product : orderedProducts) {
            covered.add(product.ingredientCode());
            byIng.computeIfAbsent(product.ingredientCode(), k -> new ArrayList<>()).add(product);
        }
        var immutableByIng = new LinkedHashMap<String, List<Product>>();
        byIng.forEach((code, list) -> {
            list.sort(Comparator.comparing(p -> p.retailer().code()));
            immutableByIng.put(code, List.copyOf(list));
        });
        this.productsByIngredient = Map.copyOf(immutableByIng);
        this.coveredCodes = Set.copyOf(covered);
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
        require(root != null && root.isObject() && root.size() == 2
                && root.has("retailers") && root.has("products")
                && root.get("retailers").isArray() && !root.get("retailers").isEmpty()
                && root.get("products").isArray(), "Invalid catalog/products.json root");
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

    private static List<Product> parseProducts(
            JsonNode root, Map<String, Ingredient> ingredients, Map<String, Retailer> retailers) {
        var loaded = new ArrayList<Product>();
        Set<String> seenRetailerUrls = new HashSet<>();
        for (JsonNode node : root.get("products")) {
            requireFields(node, PRODUCT_FIELDS, "product");
            String ingredientCode = requiredCode(node, "ingredientCode", 100);
            Ingredient ingredient = ingredients.get(ingredientCode);
            require(ingredient != null, "Unknown ingredientCode on product: " + ingredientCode);

            String retailerCode = requiredCode(node, "retailerCode", 100);
            Retailer retailer = retailers.get(retailerCode);
            require(retailer != null, "Unknown retailerCode on product: " + retailerCode);

            String name = requiredText(node, "name", 200);
            String productUrl = requiredText(node, "productUrl", 1000);
            validateProductUrl(retailer, productUrl);
            require(seenRetailerUrls.add(retailerCode + "\u0000" + productUrl),
                    "Duplicate retailer product URL: " + productUrl);

            JsonNode qtyNode = node.get("packQuantity");
            JsonNode unitNode = node.get("packUnit");
            BigDecimal packQuantity = null;
            PackUnit packUnit = null;
            if (qtyNode.isNull() && unitNode.isNull()) {
                // Loose / unweighed item; requires manual pack check in UI
            } else {
                require(qtyNode.isNumber() && unitNode.isTextual(),
                        "packQuantity and packUnit must both be null or both set on " + productUrl);
                packQuantity = qtyNode.decimalValue();
                packUnit = parseUnit(unitNode.textValue().strip(), productUrl);
                require(packQuantity.compareTo(BigDecimal.ZERO) > 0 && packQuantity.scale() <= 3,
                        "Invalid packQuantity on " + productUrl);
                require(packUnit == ingredient.unit(),
                        "Product packUnit " + packUnit + " does not match ingredient unit " + ingredient.unit()
                                + " for " + ingredientCode);
                if (packUnit == PackUnit.EACH) {
                    require(packQuantity.stripTrailingZeros().scale() <= 0,
                            "Fractional EACH packQuantity on " + productUrl);
                }
            }

            String packLabel = requiredText(node, "packLabel", 200);
            LocalDate verifiedOn;
            try {
                verifiedOn = LocalDate.parse(requiredText(node, "verifiedOn", 20));
            } catch (DateTimeParseException exception) {
                throw new IllegalStateException("Invalid verifiedOn date on " + productUrl, exception);
            }

            loaded.add(new Product(ingredientCode, retailer, name, productUrl,
                    packQuantity, packUnit, packLabel, verifiedOn));
        }
        return loaded;
    }

    private static void validateProductUrl(Retailer retailer, String productUrl) {
        URI uri = parseHttpsUri(productUrl, productUrl);
        String host = uri.getHost();
        String path = uri.getRawPath();
        String query = uri.getRawQuery();
        switch (retailer.code()) {
            case "tesco" -> require("www.tesco.ie".equals(host) && query == null
                    && path.matches("^/(?:shop|groceries)/en-IE/products/\\d+/?$"),
                    "Invalid Tesco productUrl: " + productUrl);
            case "dunnes" -> require("www.dunnesstoresgrocery.com".equals(host) && query == null
                    && path.matches("^(?:.*/)?product/[^/]+/?$"),
                    "Invalid Dunnes productUrl: " + productUrl);
            case "asia-market" -> require(("www.asiamarket.ie".equals(host) || "asiamarket.ie".equals(host))
                    && path.matches("^/(?:[a-z]{2}/)?products/[a-z0-9][a-z0-9-]*/?$")
                    && (query == null || query.matches("^variant=\\d+$")),
                    "Invalid Asia Market productUrl: " + productUrl);
            default -> {
                URI site = URI.create(retailer.websiteUrl());
                require(site.getHost().equals(host) && query == null && path != null && path.length() > 1,
                        "Invalid productUrl for " + retailer.code() + ": " + productUrl);
            }
        }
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

    public List<Product> products() { return products; }

    public Set<String> coveredIngredientCodes() { return coveredCodes; }

    public List<Product> findProducts(String ingredientCode, String retailerCode) {
        List<Product> matches = productsByIngredient.getOrDefault(ingredientCode, List.of());
        if (retailerCode == null) {
            return matches;
        }
        return matches.stream().filter(p -> p.retailer().code().equals(retailerCode)).toList();
    }
}
