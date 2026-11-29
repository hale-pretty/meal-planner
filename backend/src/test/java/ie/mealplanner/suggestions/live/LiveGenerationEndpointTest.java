package ie.mealplanner.suggestions.live;

import com.fasterxml.jackson.databind.JsonNode;
import ie.mealplanner.PostgresIntegrationTest;
import ie.mealplanner.suggestions.MealSuggestionsResponse;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.*;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ExtendWith(OutputCaptureExtension.class)
class LiveGenerationEndpointTest extends PostgresIntegrationTest {
    @Autowired TestRestTemplate http;
    @MockitoBean LiveSuggestionProvider live;

    private Map<String, Object> preferences() {
        return new HashMap<>(Map.of("cuisine", "any", "mealType", "dinner", "servings", 2,
                "maxCookingTimeMinutes", 45, "diet", "none", "excludedIngredientCodes", List.of()));
    }

    @Test void defaultLiveRoutingWhenProviderIsPresent() {
        when(live.suggest(any())).thenReturn(new MealSuggestionsResponse("live", "Generated", List.of()));
        assertThat(http.getForObject("/api/v1/options", JsonNode.class).get("generationMode").asText()).isEqualTo("live");
        var result = http.postForEntity("/api/v1/meal-suggestions", preferences(), JsonNode.class);
        assertThat(result.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(result.getBody().get("generationMode").asText()).isEqualTo("live");
    }

    @Test void explicitSampleBypassesProvider() {
        var request = preferences();
        request.put("generationMode", "sample");
        var result = http.postForEntity("/api/v1/meal-suggestions", request, JsonNode.class);
        assertThat(result.getBody().get("generationMode").asText()).isEqualTo("sample");
        verifyNoInteractions(live);
    }

    @Test void unknownModeAndInvalidPreferencesNeverReachProvider(CapturedOutput logs) {
        var request = preferences();
        request.put("generationMode", "invented");
        assertThat(http.postForEntity("/api/v1/meal-suggestions", request, JsonNode.class).getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        request.put("generationMode", "live");
        request.put("excludedIngredientCodes", List.of("private-preference-marker"));
        assertThat(http.postForEntity("/api/v1/meal-suggestions", request, JsonNode.class).getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        verifyNoInteractions(live);
        assertThat(logs.getAll()).doesNotContain("private-preference-marker");
    }
}
