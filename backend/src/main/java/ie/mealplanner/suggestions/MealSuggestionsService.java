package ie.mealplanner.suggestions;

import ie.mealplanner.preferences.PreferenceValidator;
import org.springframework.stereotype.Service;

@Service
public class MealSuggestionsService {
    private final SampleSuggestionProvider samples;
    private final PreferenceValidator validator;

    public MealSuggestionsService(SampleSuggestionProvider samples, PreferenceValidator validator) {
        this.samples = samples;
        this.validator = validator;
    }

    public MealSuggestionsResponse suggest(MealSuggestionsRequest request) {
        // Live routing is deliberately deferred until T14's usage and recovery guards exist.
        return samples.suggest(validator.validate(request.toPreferenceRequest()));
    }
}
