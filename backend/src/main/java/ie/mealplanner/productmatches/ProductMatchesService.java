package ie.mealplanner.productmatches;

import ie.mealplanner.api.FieldError;
import ie.mealplanner.catalog.Product;
import ie.mealplanner.catalog.ProductRepository;
import ie.mealplanner.catalog.IngredientRepository;
import ie.mealplanner.catalog.RetailerRepository;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ProductMatchesService {
    private final ProductRepository products;
    private final IngredientRepository ingredients;
    private final RetailerRepository retailers;

    public ProductMatchesService(ProductRepository products, IngredientRepository ingredients, RetailerRepository retailers) {
        this.products = products;
        this.ingredients = ingredients;
        this.retailers = retailers;
    }

    @Transactional(readOnly = true)
    public ProductMatchesResponse matches(ProductMatchesRequest request) {
        if (request.retailerCode() != null && retailers.findByCode(request.retailerCode()).isEmpty()) {
            throw invalid("retailerCode");
        }
        return new ProductMatchesResponse(request.items().stream().map(item -> {
            if (ingredients.findByCode(item.ingredientCode()).isEmpty()) {
                throw invalid("items");
            }
            return new ProductMatchesResponse.IngredientMatches(item.key(), item.ingredientCode(),
                    products.findMatches(item.ingredientCode(), request.retailerCode()).stream()
                            .map(product -> match(item, product)).toList());
        }).toList());
    }

    private ProductMatchesResponse.ProductMatch match(ProductMatchesRequest.Item item, Product product) {
        BigDecimal required = item.quantity() == null ? null : toCanonical(item.quantity(), item.unit());
        BigDecimal pack = product.getPackQuantity();
        boolean compatible = required != null && pack != null && product.getPackUnit() != null
                && dimension(item.unit()).equals(dimension(product.getPackUnit().name()));
        Long packs = compatible ? required.divide(pack, 0, RoundingMode.CEILING).longValueExact() : null;
        return new ProductMatchesResponse.ProductMatch(product.getRetailer().getCode(), product.getRetailer().getName(),
                product.getName(), product.getProductUrl(), product.getPackLabel(), packs, !compatible, product.getVerifiedOn());
    }

    private static BigDecimal toCanonical(BigDecimal quantity, String unit) {
        return quantity.multiply(switch (unit.trim().toUpperCase()) {
            case "KG" -> BigDecimal.valueOf(1000);
            case "L" -> BigDecimal.valueOf(1000);
            default -> BigDecimal.ONE;
        });
    }

    private static String dimension(String unit) {
        return switch (unit.trim().toUpperCase()) {
            case "G", "KG" -> "mass";
            case "ML", "L" -> "volume";
            case "EACH", "EA", "COUNT" -> "count";
            default -> "unknown";
        };
    }

    private static InvalidProductMatchesException invalid(String field) {
        return new InvalidProductMatchesException(List.of(new FieldError(field, "Choose a supported value")));
    }
}
