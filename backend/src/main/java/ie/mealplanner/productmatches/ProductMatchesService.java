package ie.mealplanner.productmatches;

import ie.mealplanner.api.FieldError;
import ie.mealplanner.catalog.CatalogLibrary;
import ie.mealplanner.catalog.Ingredient;
import ie.mealplanner.catalog.Product;
import ie.mealplanner.catalog.Retailer;
import ie.mealplanner.productmatches.rag.RagProductMatcher;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

@Service
public class ProductMatchesService {
    private final CatalogLibrary catalog;
    private final RagProductMatcher ragMatcher;

    public ProductMatchesService(CatalogLibrary catalog) {
        this(catalog, Optional.empty());
    }

    public ProductMatchesService(CatalogLibrary catalog, Optional<RagProductMatcher> ragMatcher) {
        if (catalog == null) {
            throw new IllegalArgumentException("catalog required");
        }
        this.catalog = catalog;
        this.ragMatcher = ragMatcher == null ? null : ragMatcher.orElse(null);
    }

    @Autowired
    public ProductMatchesService(CatalogLibrary catalog, ObjectProvider<RagProductMatcher> ragMatcherProvider) {
        this(catalog, Optional.ofNullable(ragMatcherProvider.getIfAvailable()));
    }

    public ProductMatchesResponse matches(ProductMatchesRequest request) {
        List<Retailer> targetRetailers;
        if (request.retailerCode() != null) {
            Retailer r = catalog.findRetailer(request.retailerCode()).orElseThrow(() -> invalid("retailerCode"));
            targetRetailers = List.of(r);
        } else {
            targetRetailers = catalog.retailers();
        }

        // Validate all requested ingredient codes upfront before firing concurrent RAG tasks
        List<Ingredient> resolvedIngredients = request.items().stream()
                .map(item -> catalog.findIngredient(item.ingredientCode()).orElseThrow(() -> invalid("items")))
                .toList();

        if (ragMatcher != null && ragMatcher.hasEmbeddedProducts()) {
            return ragMatcher.matchBasket(request, resolvedIngredients, targetRetailers);
        }

        return new ProductMatchesResponse(request.items().stream()
                .map(item -> new ProductMatchesResponse.IngredientMatches(
                        item.key(),
                        item.ingredientCode(),
                        catalog.findProducts(item.ingredientCode(), request.retailerCode()).stream()
                                .map(product -> matchStatic(item, product))
                                .toList()))
                .toList());
    }

    private ProductMatchesResponse.ProductMatch matchStatic(ProductMatchesRequest.Item item, Product product) {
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
