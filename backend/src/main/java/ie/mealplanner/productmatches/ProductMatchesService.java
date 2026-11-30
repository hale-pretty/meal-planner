package ie.mealplanner.productmatches;

import ie.mealplanner.api.FieldError;
import ie.mealplanner.catalog.CatalogLibrary;
import ie.mealplanner.catalog.Product;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;
import java.util.Locale;
import org.springframework.stereotype.Service;

@Service
public class ProductMatchesService {
    private final CatalogLibrary catalog;

    public ProductMatchesService(CatalogLibrary catalog) {
        if (catalog == null) {
            throw new IllegalArgumentException("catalog required");
        }
        this.catalog = catalog;
    }

    public ProductMatchesResponse matches(ProductMatchesRequest request) {
        if (request.retailerCode() != null && catalog.findRetailer(request.retailerCode()).isEmpty()) {
            throw invalid("retailerCode");
        }
        return new ProductMatchesResponse(request.items().stream().map(item -> {
            if (catalog.findIngredient(item.ingredientCode()).isEmpty()) {
                throw invalid("items");
            }
            return new ProductMatchesResponse.IngredientMatches(item.key(), item.ingredientCode(),
                    catalog.findProducts(item.ingredientCode(), request.retailerCode()).stream()
                            .map(product -> match(item, product)).toList());
        }).toList());
    }

    private ProductMatchesResponse.ProductMatch match(ProductMatchesRequest.Item item, Product product) {
        String normalizedUnit = item.unit().trim().toUpperCase(Locale.ROOT);
        BigDecimal pack = product.packQuantity();
        boolean compatible = pack != null && product.packUnit() != null
                && product.packUnit().name().equals(normalizedUnit);
        Long packs = compatible ? item.quantity().divide(pack, 0, RoundingMode.CEILING).longValueExact() : null;
        return new ProductMatchesResponse.ProductMatch(product.retailer().code(), product.retailer().name(),
                product.name(), product.productUrl(), product.packLabel(), packs, !compatible, product.verifiedOn());
    }

    private static InvalidProductMatchesException invalid(String field) {
        return new InvalidProductMatchesException(List.of(new FieldError(field, "Choose a supported value")));
    }
}
