package ie.mealplanner.productmatches.rag;

import ie.mealplanner.catalog.Ingredient;
import java.util.List;

public interface RagCulinarySelector {
    SqliteRetailerCatalog.CachedDecision selectValidCandidates(
            Ingredient ingredient,
            List<RagProductMatcher.RetrievedCandidate> candidates);
}
