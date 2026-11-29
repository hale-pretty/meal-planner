package ie.mealplanner.suggestions.live;

import com.fasterxml.jackson.databind.ObjectMapper;
import ie.mealplanner.catalog.IngredientRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import ie.mealplanner.catalog.Ingredient;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.mock.http.client.MockClientHttpResponse;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.web.client.RestClient;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class LiveGenerationConfigurationTest {
    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withUserConfiguration(LiveGenerationConfiguration.class)
            .withBean(IngredientRepository.class, () -> mock(IngredientRepository.class))
            .withBean(ie.mealplanner.catalog.ProductRepository.class, () -> {
                var repository = mock(ie.mealplanner.catalog.ProductRepository.class);
                when(repository.findCoveredIngredientCodes()).thenReturn(java.util.Set.of("potato-fresh"));
                return repository;
            })
            .withBean(RestClient.Builder.class, RestClient::builder)
            .withBean(ObjectMapper.class, ObjectMapper::new);

    @Test void disabledByDefaultWithoutCredentials() {
        runner.run(context -> {
            assertThat(context).hasNotFailed().doesNotHaveBean(LiveSuggestionProvider.class);
            verifyNoInteractions(context.getBean(IngredientRepository.class));
        });
    }
    @Test void explicitlyDisabledIgnoresMissingCredentials() {
        runner.withPropertyValues("meal-planner.live.enabled=false").run(context ->
                assertThat(context).hasNotFailed().doesNotHaveBean(LiveSuggestionProvider.class));
    }
    @Test void enabledRequiresAnExplicitProvider() {
        runner.withPropertyValues("meal-planner.live.enabled=true",
                "meal-planner.live.api-key=test-only", "meal-planner.live.model=test-model").run(context -> {
            assertThat(context).hasFailed();
            assertThat(context.getStartupFailure()).hasRootCauseMessage("Live generation requires meal-planner.live.provider");
        });
    }

    @ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings = {"", "  "})
    void enabledRejectsABlankProvider(String provider) {
        runner.withPropertyValues("meal-planner.live.enabled=true", "meal-planner.live.provider=" + provider).run(context -> {
            assertThat(context).hasFailed();
            assertThat(context.getStartupFailure()).hasRootCauseMessage("Live generation requires meal-planner.live.provider");
        });
    }

    @Test void enabledRequiresKey() {
        runner.withPropertyValues("meal-planner.live.enabled=true", "meal-planner.live.provider=openai", "meal-planner.live.model=test-model").run(context -> {
            assertThat(context).hasFailed();
            assertThat(context.getStartupFailure()).hasRootCauseMessage("Live generation requires meal-planner.live.api-key");
        });
    }
    @Test void enabledRequiresModel() {
        runner.withPropertyValues("meal-planner.live.enabled=true", "meal-planner.live.provider=openai", "meal-planner.live.api-key=test-only").run(context -> {
            assertThat(context).hasFailed();
            assertThat(context.getStartupFailure()).hasRootCauseMessage("Live generation requires meal-planner.live.model");
        });
    }
    @Test void enabledCreatesAdapterWithoutMakingRequests() {
        runner.withPropertyValues("meal-planner.live.enabled=true", "meal-planner.live.provider=openai", "meal-planner.live.api-key=test-only",
                "meal-planner.live.model=test-model").run(context -> {
            assertThat(context).hasNotFailed().hasSingleBean(LiveSuggestionProvider.class);
            verifyNoInteractions(context.getBean(IngredientRepository.class));
        });
    }

    @Test void deepSeekRequiresItsOwnKeyEvenWhenOpenAiIsConfigured() {
        runner.withPropertyValues("meal-planner.live.enabled=true", "meal-planner.live.provider=deepseek",
                "meal-planner.live.api-key=openai-test-key", "meal-planner.live.model=openai-test-model",
                "meal-planner.live.deepseek.model=deepseek-test-model").run(context -> {
            assertThat(context).hasFailed();
            assertThat(context.getStartupFailure()).hasRootCauseMessage("Live generation requires meal-planner.live.deepseek.api-key");
        });
    }

    @Test void deepSeekRequiresItsOwnModelEvenWhenOpenAiIsConfigured() {
        runner.withPropertyValues("meal-planner.live.enabled=true", "meal-planner.live.provider=deepseek",
                "meal-planner.live.api-key=openai-test-key", "meal-planner.live.model=openai-test-model",
                "meal-planner.live.deepseek.api-key=deepseek-test-key").run(context -> {
            assertThat(context).hasFailed();
            assertThat(context.getStartupFailure()).hasRootCauseMessage("Live generation requires meal-planner.live.deepseek.model");
        });
    }

    @Test void rejectsAnUnknownProvider() {
        runner.withPropertyValues("meal-planner.live.enabled=true", "meal-planner.live.provider=unknown").run(context -> {
            assertThat(context).hasFailed();
            assertThat(context.getStartupFailure()).hasRootCauseMessage("Set meal-planner.live.provider to openai or deepseek");
        });
    }

    @ParameterizedTest
    @CsvSource({"openai,https://api.openai.com/v1/responses", "deepseek,https://api.deepseek.com/responses"})
    void sendsTheSelectedCredentialsAndModelToTheSelectedEndpoint(String provider, String endpoint) {
        var mapper = new ObjectMapper();
        var builder = RestClient.builder().requestInterceptor((request, body, execution) -> {
            assertThat(request.getURI().toString()).isEqualTo(endpoint);
            assertThat(request.getHeaders().getFirst("Authorization")).isEqualTo("Bearer " + provider + "-test-key");
            var payload = mapper.readTree(new String(body, StandardCharsets.UTF_8));
            assertThat(payload.get("model").asText()).isEqualTo(provider + "-test-model");
            assertThat(payload.at("/text/format/type").asText()).isEqualTo("json_schema");
            assertThat(payload.get("max_output_tokens").asInt()).isEqualTo(6000);
            var response = new MockClientHttpResponse("{\"status\":\"incomplete\",\"incomplete_details\":{\"reason\":\"max_output_tokens\"}}"
                    .getBytes(StandardCharsets.UTF_8), HttpStatus.OK);
            response.getHeaders().setContentType(MediaType.APPLICATION_JSON);
            return response; // Intercept both hosts locally, without invoking the HTTP transport.
        });
        new ApplicationContextRunner().withUserConfiguration(LiveGenerationConfiguration.class)
                .withBean(IngredientRepository.class, () -> mock(IngredientRepository.class))
            .withBean(ie.mealplanner.catalog.ProductRepository.class, () -> {
                var repository = mock(ie.mealplanner.catalog.ProductRepository.class);
                when(repository.findCoveredIngredientCodes()).thenReturn(java.util.Set.of("potato-fresh"));
                return repository;
            })
                .withBean(ObjectMapper.class, () -> mapper)
                .withBean(RestClient.Builder.class, () -> builder)
                .withPropertyValues("meal-planner.live.enabled=true", "meal-planner.live.provider=" + provider,
                        "meal-planner.live.api-key=openai-test-key", "meal-planner.live.model=openai-test-model",
                        "meal-planner.live.deepseek.api-key=deepseek-test-key", "meal-planner.live.deepseek.model=deepseek-test-model")
                .run(context -> {
                    assertThat(context).hasNotFailed();
                    when(context.getBean(IngredientRepository.class).findAllByOrderByNameAscCodeAsc())
                            .thenReturn(List.of(new Ingredient("potato-fresh", "Potatoes", "fresh")));
                    assertThatThrownBy(() -> context.getBean(LiveSuggestionProvider.class)
                            .suggest(GuardedLiveGenerationTest.PREFERENCES))
                            .isInstanceOfSatisfying(GenerationFailure.class,
                                    error -> assertThat(error.category()).isEqualTo(GenerationFailure.Category.INCOMPLETE));
                });
    }
}
