package ie.mealplanner.productmatches;

import ie.mealplanner.api.FieldError;
import java.util.List;

public class InvalidProductMatchesException extends RuntimeException {
    private final List<FieldError> fieldErrors;

    public InvalidProductMatchesException(List<FieldError> fieldErrors) {
        super("Invalid product match request");
        this.fieldErrors = List.copyOf(fieldErrors);
    }

    public List<FieldError> fieldErrors() { return fieldErrors; }
}
