package ie.mealplanner.suggestions.live;

/** Safe internal category; never retain provider bodies or exception messages. */
public final class GenerationFailure extends RuntimeException {
    public enum Category {
        UNAVAILABLE(503, "GENERATION_UNAVAILABLE", "Live generation is unavailable. You can use samples."),
        TIMEOUT(504, "GENERATION_TIMEOUT", "Live generation took too long. Try again or use samples."),
        REFUSED(422, "GENERATION_REFUSED", "We couldn't generate these meals. Adjust your preferences or use samples."),
        INCOMPLETE(422, "GENERATION_INCOMPLETE", "We couldn't finish generating the meals. Try again or use samples."),
        INVALID_OUTPUT(422, "GENERATION_INVALID_OUTPUT", "We couldn't generate compatible meals. Try again or use samples."),
        PROVIDER_FAILURE(503, "GENERATION_PROVIDER_FAILURE", "The meal generation service is unavailable. Try again or use samples.");

        public final int status;
        public final String code;
        public final String message;

        Category(int status, String code, String message) {
            this.status = status;
            this.code = code;
            this.message = message;
        }
    }

    private final Category category;

    public GenerationFailure(Category category) {
        super("Meal generation failed");
        this.category = category;
    }

    public Category category() {
        return category;
    }
}
