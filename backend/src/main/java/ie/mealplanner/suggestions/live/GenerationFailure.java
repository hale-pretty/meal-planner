package ie.mealplanner.suggestions.live;

/** Safe internal category; never retain provider bodies or exception messages. */
public final class GenerationFailure extends RuntimeException {
    public enum Category { REFUSED, INCOMPLETE, INVALID_OUTPUT, PROVIDER_FAILURE }
    private final Category category;

    public GenerationFailure(Category category) {
        super("Meal generation failed");
        this.category = category;
    }

    public Category category() { return category; }
}
