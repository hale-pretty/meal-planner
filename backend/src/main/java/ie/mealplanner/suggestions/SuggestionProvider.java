package ie.mealplanner.suggestions;

import ie.mealplanner.preferences.PreferenceRequest;

/** Implementations receive validated preferences and return the shared recipe contract. */
public interface SuggestionProvider {
    MealSuggestionsResponse suggest(PreferenceRequest request);
}
