package ie.mealplanner.productmatches;

import ie.mealplanner.api.FieldError;
import ie.mealplanner.catalog.IngredientRepository;
import ie.mealplanner.catalog.Product;
import ie.mealplanner.catalog.ProductRepository;
import ie.mealplanner.catalog.RetailerRepository;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;
import java.util.Locale;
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
        retailersRepoCheck(retailers);
        this.retailers = retailers;
    }

    private static void retailersRepoCheck(RetailerRepository retailers) {
        if (retailers == null) throw new IllegalArgumentException("retailers required");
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
        String normalizedUnit = item.unit().trim().toUpperCase(Locale.ROOT);
        BigDecimal pack = product.getPackQuantity();
        boolean compatible = pack != null && product.getPackUnit() != null
                && product.getPackUnit().name().equals(normalizedUnit);
        Long packs = compatible ? item.quantity().divide(pack, 0, RoundingMode.CEILING).longValueExact() : null;
        return new ProductMatchesResponse.ProductMatch(product.getRetailer().getCode(), product.getRetailer().getName(),
                product.getName(), product.getProductUrl(), product.getPackLabel(), packs, !compatible, product.getVerifiedOn());
    }

    private static InvalidProductMatchesException invalid(String field) {
        return new InvalidProductMatchesException(List.of(new FieldError(field, "Choose a supported value")));
    }
}
