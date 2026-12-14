package ie.mealplanner.productmatches;

import com.fasterxml.jackson.annotation.JsonCreator;
import java.time.LocalDate;
import java.util.List;

public record ProductMatchesResponse(List<IngredientMatches> items, String assistantNote) {
    @JsonCreator
    public ProductMatchesResponse {
    }

    public ProductMatchesResponse(List<IngredientMatches> items) {
        this(items, null);
    }

    public record IngredientMatches(
            String key,
            String ingredientCode,
            List<ProductMatch> products,
            String assistantReason) {
        @JsonCreator
        public IngredientMatches {
        }

        public IngredientMatches(String key, String ingredientCode, List<ProductMatch> products) {
            this(key, ingredientCode, products, null);
        }
    }

    public record ProductMatch(
            String retailerCode,
            String retailerName,
            String name,
            String productUrl,
            String packLabel,
            Long packsNeeded,
            boolean manualCheckRequired,
            LocalDate verifiedOn,
            boolean recommended) {
        @JsonCreator
        public ProductMatch {
        }

        public ProductMatch(
                String retailerCode,
                String retailerName,
                String name,
                String productUrl,
                String packLabel,
                Long packsNeeded,
                boolean manualCheckRequired,
                LocalDate verifiedOn) {
            this(retailerCode, retailerName, name, productUrl, packLabel,
                    packsNeeded, manualCheckRequired, verifiedOn, false);
        }
    }
}
