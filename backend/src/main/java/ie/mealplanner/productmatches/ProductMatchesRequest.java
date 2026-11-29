package ie.mealplanner.productmatches;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import jakarta.validation.constraints.Digits;
import java.math.BigDecimal;
import java.util.List;

public record ProductMatchesRequest(
        @NotNull @Size(max = 100) @NotEmpty List<@NotNull @Valid Item> items,
        String retailerCode) {
    public record Item(
            @NotBlank @Size(max = 200) String key,
            @NotBlank @Size(max = 100) String ingredientCode,
            @Positive @Digits(integer = 9, fraction = 3) BigDecimal quantity,
            @Size(max = 30) String unit) {
        @jakarta.validation.constraints.AssertTrue(message = "Provide both quantity and unit, or neither")
        public boolean isQuantityPairValid() {
            return quantity == null ? unit == null : unit != null && java.util.Set.of("G","KG","ML","L","EACH","EA","COUNT").contains(unit.toUpperCase(java.util.Locale.ROOT));
        }
    }
}
