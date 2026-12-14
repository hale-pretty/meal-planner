package ie.mealplanner.productmatches.rag;

import ie.mealplanner.catalog.Ingredient;
import ie.mealplanner.catalog.PackUnit;
import ie.mealplanner.catalog.Retailer;
import ie.mealplanner.productmatches.ProductMatchesRequest;
import java.math.BigDecimal;
import java.util.List;

public interface RagCulinarySelector {
    String DEFAULT_SHOPPER_PREFERENCE = String.join("\n",
            "- For Asian specialty ingredients (such as soy sauce, miso, mirin, rice vinegar, sesame oil, oyster/hoisin/fish sauce, curry pastes, rice noodles, udon, ramen, tofu, edamame, pak choi, Asian spices and condiments), prioritize Asia Market (store: \"asia-market\") FIRST, then Dunnes Stores (\"dunnes\"), then Tesco (\"tesco\").",
            "- For normal everyday groceries (meat, poultry, seafood, dairy, milk, eggs, butter, cheese, fresh produce, herbs, bakery, pasta, grains, tinned goods, baking, Western pantry), prioritize Dunnes Stores (store: \"dunnes\") FIRST — choosing \"Dunnes Stores Simply Better\" whenever a suitable option exists, otherwise regular Dunnes — and Tesco (store: \"tesco\") SECOND.",
            "- For pack size vs. recipe neededQuantity: ALWAYS prefer candidates with fitsUnderNeeded=true (choosing the BIGGEST packQty <= neededQuantity) over candidates with fitsUnderNeeded=false. ONLY pick a fitsUnderNeeded=false candidate when NO valid culinary match in the preferred store has fitsUnderNeeded=true, in which case choose the SMALLEST packQty > neededQuantity to minimize leftover waste.");

    record BasketPromptInput(
            ProductMatchesRequest.RecipeContext recipe,
            String shopperPreference,
            List<BasketItemInput> items) { }

    record BasketItemInput(
            String key,
            Ingredient ingredient,
            BigDecimal neededQuantity,
            PackUnit unit,
            String note,
            List<BasketCandidate> candidates) { }

    record BasketCandidate(
            String id,
            Retailer retailer,
            SqliteRetailerCatalog.EmbeddedProduct product,
            ProductPackParser.ParsedPack pack,
            Long packsNeeded,
            Boolean fitsUnderNeeded,
            BigDecimal leftoverQuantity,
            double score) { }

    SqliteRetailerCatalog.BasketDecision selectForBasket(BasketPromptInput input);
}
