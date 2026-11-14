package ie.mealplanner.suggestions.live;

import com.fasterxml.jackson.databind.JsonNode;
import ie.mealplanner.PostgresIntegrationTest;
import ie.mealplanner.suggestions.MealSuggestionsResponse;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.*;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static ie.mealplanner.suggestions.live.GenerationFailure.Category.*;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ExtendWith(OutputCaptureExtension.class)
class LiveGenerationEndpointTest extends PostgresIntegrationTest {
    @Autowired TestRestTemplate http;
    @MockitoBean LiveSuggestionProvider live;
    @MockitoBean LiveUsageLimiter limiter;

    private Map<String, Object> preferences() {
        return new HashMap<>(Map.of("cuisine", "any", "mealType", "dinner", "servings", 2,
                "maxCookingTimeMinutes", 45, "diet", "none", "excludedIngredientCodes", List.of()));
    }

    @Test void defaultLiveRoutingAndCorrelationUseOneRequestId(CapturedOutput logs) {
        when(live.suggest(any(), any())).thenAnswer(invocation -> {
            ((GenerationContext) invocation.getArgument(1)).attempts.incrementAndGet();
            return new MealSuggestionsResponse("live", "Generated", List.of());
        });
        assertThat(http.getForObject("/api/v1/options", JsonNode.class).get("generationMode").asText()).isEqualTo("live");
        var result = http.postForEntity("/api/v1/meal-suggestions", preferences(), JsonNode.class);
        assertThat(result.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(result.getBody().get("generationMode").asText()).isEqualTo("live");
        assertThat(UUID.fromString(result.getHeaders().getFirst("X-Request-ID"))).isNotNull();
        verify(limiter).acquire("127.0.0.1");
        assertThat(logs.getOut()).contains("attempts=1", "category=SUCCESS");
    }

    @Test void explicitSampleBypassesUsageLimitsAndProvider() {
        var request = preferences();
        request.put("generationMode", "sample");
        var result = http.postForEntity("/api/v1/meal-suggestions", request, JsonNode.class);
        assertThat(result.getBody().get("generationMode").asText()).isEqualTo("sample");
        verifyNoInteractions(live, limiter);
    }

    @Test void unknownModeAndInvalidPreferencesNeverReachProvider(CapturedOutput logs) {
        var request = preferences();
        request.put("generationMode", "invented");
        assertThat(http.postForEntity("/api/v1/meal-suggestions", request, JsonNode.class).getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        request.put("generationMode", "live");
        request.put("excludedIngredientCodes", List.of("private-preference-marker"));
        assertThat(http.postForEntity("/api/v1/meal-suggestions", request, JsonNode.class).getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        verifyNoInteractions(live, limiter);
        assertThat(logs.getAll()).doesNotContain("private-preference-marker");
    }

    @Test void limitsReturnRetryAfterAndMatchingRequestIdAndIgnoreForwardedIdentity() {
        doThrow(new GenerationFailure(RATE_LIMITED, 120)).when(limiter).acquire("127.0.0.1");
        var headers = new HttpHeaders();
        headers.set("X-Forwarded-For", "untrusted-address");
        var response = http.exchange("/api/v1/meal-suggestions", HttpMethod.POST,
                new HttpEntity<>(preferences(), headers), JsonNode.class);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(response.getHeaders().getFirst("Retry-After")).isEqualTo("120");
        assertThat(response.getBody().get("requestId").asText()).isEqualTo(response.getHeaders().getFirst("X-Request-ID"));
        verifyNoInteractions(live);
    }
}
