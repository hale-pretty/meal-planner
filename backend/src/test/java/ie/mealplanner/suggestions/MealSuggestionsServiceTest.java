package ie.mealplanner.suggestions;

import ie.mealplanner.preferences.*;
import ie.mealplanner.suggestions.live.*;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class MealSuggestionsServiceTest {
    @Test void validatesBeforeCallingSampleProvider() {
        var samples = mock(SampleSuggestionProvider.class);
        var validator = mock(PreferenceValidator.class);
        var request = new MealSuggestionsRequest(Cuisine.ANY, MealType.DINNER, 2, 30, Diet.NONE, List.of(), "sample");
        var validated = request.toPreferenceRequest();
        var response = new MealSuggestionsResponse("sample", "Samples", List.of());
        when(validator.validate(validated)).thenReturn(validated);
        when(samples.suggest(validated)).thenReturn(response);
        assertThat(new MealSuggestionsService(samples, validator, mock(GuardedLiveGeneration.class)).suggest(request, "local", new GenerationContext())).isSameAs(response);
        var order = inOrder(validator, samples);
        order.verify(validator).validate(validated);
        order.verify(samples).suggest(validated);
    }

    @Test void invalidPreferencesDoNotReachProvider() {
        var samples = mock(SampleSuggestionProvider.class);
        var validator = mock(PreferenceValidator.class);
        var request = new MealSuggestionsRequest(Cuisine.ANY, MealType.DINNER, 2, 30, Diet.NONE, List.of("unknown"));
        when(validator.validate(any())).thenThrow(new InvalidPreferencesException(List.of()));
        assertThatThrownBy(() -> new MealSuggestionsService(samples, validator, mock(GuardedLiveGeneration.class)).suggest(request, "local", new GenerationContext()))
                .isInstanceOf(InvalidPreferencesException.class);
        verifyNoInteractions(samples);
    }
}
