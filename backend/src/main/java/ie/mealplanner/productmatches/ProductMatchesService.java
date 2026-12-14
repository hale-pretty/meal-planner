package ie.mealplanner.productmatches;

import ie.mealplanner.api.FieldError;
import ie.mealplanner.catalog.CatalogLibrary;
import ie.mealplanner.catalog.Ingredient;
import ie.mealplanner.catalog.Retailer;
import ie.mealplanner.productmatches.rag.RagProductMatcher;
import java.util.List;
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

        List<Ingredient> resolvedIngredients = request.items().stream()
                .map(item -> catalog.findIngredient(item.ingredientCode()).orElseThrow(() -> invalid("items")))
                .toList();

        if (ragMatcher != null && ragMatcher.hasEmbeddedProducts()) {
            return ragMatcher.matchBasket(request, resolvedIngredients, targetRetailers);
        }

        return new ProductMatchesResponse(request.items().stream()
                .map(item -> new ProductMatchesResponse.IngredientMatches(item.key(), item.ingredientCode(), List.of()))
                .toList());
    }

    private static InvalidProductMatchesException invalid(String field) {
        return new InvalidProductMatchesException(List.of(new FieldError(field, "Choose a supported value")));
    }
}
