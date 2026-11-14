package ie.mealplanner.suggestions;

import ie.mealplanner.preferences.PreferenceValidator;
import ie.mealplanner.preferences.InvalidPreferencesException;
import ie.mealplanner.api.FieldError;
import ie.mealplanner.suggestions.live.GenerationContext;
import ie.mealplanner.suggestions.live.GuardedLiveGeneration;
import java.util.List;
import org.springframework.stereotype.Service;

@Service
public class MealSuggestionsService {
    private final SampleSuggestionProvider samples;
    private final PreferenceValidator validator;
    private final GuardedLiveGeneration live;

    public MealSuggestionsService(SampleSuggestionProvider samples, PreferenceValidator validator, GuardedLiveGeneration live) {
        this.samples = samples;
        this.validator = validator;
        this.live = live;
    }

    public MealSuggestionsResponse suggest(MealSuggestionsRequest request, String address, GenerationContext context) {
        var preferences = validator.validate(request.toPreferenceRequest());
        String mode = request.generationMode() == null ? live.defaultMode() : request.generationMode();
        if ("sample".equals(mode)) return samples.suggest(preferences);
        if ("live".equals(mode)) return live.suggest(preferences, address, context);
        throw new InvalidPreferencesException(List.of(new FieldError("generationMode", "Choose live or sample")));
    }
}
