package ie.mealplanner.productmatches;

import com.fasterxml.jackson.annotation.JsonCreator;
import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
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
        String retailerCode,
        @Valid RecipeContext recipe,
        @Size(max = 2000) String shopperPreference) {
    private static final Set<String> BASE_UNITS = Set.of("G", "ML", "EACH");

    @JsonCreator
    public ProductMatchesRequest {
    }

    public ProductMatchesRequest(List<Item> items, String retailerCode) {
        this(items, retailerCode, null, null);
    }

    public record RecipeContext(
            @Size(max = 100) String code,
            @Size(max = 200) String name,
            @Size(max = 60) String cuisine,
            @Min(1) @Max(8) Integer servings,
            @Size(max = 40) String diet,
            @Min(1) @Max(21) Integer mealCount,
            @Min(1) @Max(7) Integer planDays) {
        public RecipeContext(String code, String name, String cuisine, Integer servings, String diet) {
            this(code, name, cuisine, servings, diet, null, null);
        }
    }

    public record Item(
            @NotBlank @Size(max = 200) String key,
            @NotBlank @Size(max = 100) String ingredientCode,
            @NotNull @Positive @Digits(integer = 9, fraction = 3) BigDecimal quantity,
            @NotBlank @Size(max = 10) String unit,
            @Size(max = 300) String note) {

        @JsonCreator
        public Item {
        }

        public Item(String key, String ingredientCode, BigDecimal quantity, String unit) {
            this(key, ingredientCode, quantity, unit, null);
        }

        @AssertTrue(message = "Unit must be G, ML, or EACH")
        public boolean isUnitSupported() {
            return unit != null && BASE_UNITS.contains(unit.trim().toUpperCase(Locale.ROOT));
        }
    }
}
