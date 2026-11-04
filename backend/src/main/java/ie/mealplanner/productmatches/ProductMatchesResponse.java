package ie.mealplanner.productmatches;

import java.time.LocalDate;
import java.util.List;

public record ProductMatchesResponse(List<IngredientMatches> items) {
    public record IngredientMatches(String key, String ingredientCode, List<ProductMatch> products) { }
    public record ProductMatch(String retailerCode, String retailerName, String name, String productUrl,
            String packLabel, Long packsNeeded, boolean manualCheckRequired, LocalDate verifiedOn) { }
}
