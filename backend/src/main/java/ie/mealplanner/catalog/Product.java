package ie.mealplanner.catalog;

import java.math.BigDecimal;
import java.time.LocalDate;

public record Product(
        String ingredientCode,
        Retailer retailer,
        String name,
        String productUrl,
        BigDecimal packQuantity,
        PackUnit packUnit,
        String packLabel,
        LocalDate verifiedOn) { }
