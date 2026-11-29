package ie.mealplanner.suggestions;

import ie.mealplanner.api.FieldError;
import ie.mealplanner.preferences.InvalidPreferencesException;
import ie.mealplanner.preferences.PreferenceValidator;
import ie.mealplanner.suggestions.live.GenerationFailure;
import ie.mealplanner.suggestions.live.LiveSuggestionProvider;
import java.util.List;
import java.util.Optional;
import org.springframework.stereotype.Service;

import static ie.mealplanner.suggestions.live.GenerationFailure.Category.UNAVAILABLE;

@Service
public class MealSuggestionsService {
    private final SampleSuggestionProvider samples;
    private final PreferenceValidator validator;
    private final Optional<LiveSuggestionProvider> live;

    public MealSuggestionsService(SampleSuggestionProvider samples, PreferenceValidator validator,
            Optional<LiveSuggestionProvider> live) {
        this.samples = samples;
        this.validator = validator;
        this.live = live;
    }

    public String defaultMode() {
        return live.isPresent() ? "live" : "sample";
    }

    public MealSuggestionsResponse suggest(MealSuggestionsRequest request) {
        var preferences = validator.validate(request.toPreferenceRequest());
        String mode = request.generationMode() == null ? defaultMode() : request.generationMode();
        if ("sample".equals(mode)) {
            return samples.suggest(preferences);
        }
        if ("live".equals(mode)) {
            return live.orElseThrow(() -> new GenerationFailure(UNAVAILABLE)).suggest(preferences);
        }
        throw new InvalidPreferencesException(List.of(new FieldError("generationMode", "Choose live or sample")));
    }
}
