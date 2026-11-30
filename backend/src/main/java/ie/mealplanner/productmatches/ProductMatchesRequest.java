package ie.mealplanner.productmatches;

import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.List;
import java.util.Locale;
import java.util.Set;

public record ProductMatchesRequest(
        @NotNull @Size(max = 100) @NotEmpty List<@NotNull @Valid Item> items,
        String retailerCode) {
    private static final Set<String> BASE_UNITS = Set.of("G", "ML", "EACH");

    public record Item(
            @NotBlank @Size(max = 200) String key,
            @NotBlank @Size(max = 100) String ingredientCode,
            @NotNull @Positive @Digits(integer = 9, fraction = 3) BigDecimal quantity,
            @NotBlank @Size(max = 10) String unit) {
        @AssertTrue(message = "Unit must be G, ML, or EACH")
        public boolean isUnitSupported() {
            return unit != null && BASE_UNITS.contains(unit.trim().toUpperCase(Locale.ROOT));
        }
    }
}
