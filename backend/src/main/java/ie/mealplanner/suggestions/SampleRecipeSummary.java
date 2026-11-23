package ie.mealplanner.suggestions;

import java.util.List;

/** Original yield and nullable source time, independent of the live recipe contract. */
public record SampleRecipeSummary(String code, String name, String nativeName, String cuisine,
        String countryCode, String collection, String region, List<String> mealTypes,
        Integer totalTimeMinutes, String originalYield, String sourceAuthor, String sourceUrl) { }
