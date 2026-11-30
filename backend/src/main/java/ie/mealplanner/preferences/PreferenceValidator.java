package ie.mealplanner.preferences;

import ie.mealplanner.api.FieldError;
import ie.mealplanner.catalog.CatalogLibrary;
import jakarta.validation.Validator;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import org.springframework.stereotype.Service;

@Service
public class PreferenceValidator {
    private final Validator validator;
    private final CatalogLibrary catalog;

    public PreferenceValidator(Validator validator, CatalogLibrary catalog) {
        this.validator = validator;
        this.catalog = catalog;
    }

    public PreferenceRequest validate(PreferenceRequest request) {
        if (request == null) {
            throw new InvalidPreferencesException(List.of(new FieldError("preferences", "Provide preferences")));
        }
        List<FieldError> errors = new ArrayList<>();
        validator.validate(request).forEach(error -> errors.add(
                new FieldError(error.getPropertyPath().toString(), error.getMessage())));
        if (request.maxCookingTimeMinutes() != null && !PreferenceChoices.COOKING_TIMES.contains(request.maxCookingTimeMinutes())) {
            errors.add(new FieldError("maxCookingTimeMinutes", "Choose a supported cooking time"));
        }
        if (!errors.isEmpty()) { throw invalid(errors); }

        if (!request.excludedIngredientCodes().stream().allMatch(code -> catalog.ingredient(code) != null)) {
            errors.add(new FieldError("excludedIngredientCodes", "Choose known ingredient codes"));
        }
        if (request.retailerCode() != null && (request.retailerCode().isBlank()
                || catalog.findRetailer(request.retailerCode()).isEmpty())) {
            errors.add(new FieldError("retailerCode", "Choose a supported retailer"));
        }
        if (!errors.isEmpty()) { throw invalid(errors); }
        return request;
    }

    private InvalidPreferencesException invalid(List<FieldError> errors) {
        errors.sort(Comparator.comparing(FieldError::field).thenComparing(FieldError::message));
        return new InvalidPreferencesException(errors);
    }
}
