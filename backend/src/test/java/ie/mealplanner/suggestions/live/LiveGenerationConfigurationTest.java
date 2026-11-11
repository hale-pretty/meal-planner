package ie.mealplanner.suggestions.live;

import com.fasterxml.jackson.databind.ObjectMapper;
import ie.mealplanner.catalog.IngredientRepository;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class LiveGenerationConfigurationTest {
    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withUserConfiguration(LiveGenerationConfiguration.class)
            .withBean(IngredientRepository.class, () -> mock(IngredientRepository.class))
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
    @Test void enabledRequiresKey() {
        runner.withPropertyValues("meal-planner.live.enabled=true", "meal-planner.live.model=test-model").run(context -> {
            assertThat(context).hasFailed();
            assertThat(context.getStartupFailure()).hasRootCauseMessage("Live generation requires meal-planner.live.api-key");
        });
    }
    @Test void enabledRequiresModel() {
        runner.withPropertyValues("meal-planner.live.enabled=true", "meal-planner.live.api-key=test-only").run(context -> {
            assertThat(context).hasFailed();
            assertThat(context.getStartupFailure()).hasRootCauseMessage("Live generation requires meal-planner.live.model");
        });
    }
    @Test void enabledCreatesAdapterWithoutMakingRequests() {
        runner.withPropertyValues("meal-planner.live.enabled=true", "meal-planner.live.api-key=test-only",
                "meal-planner.live.model=test-model").run(context -> {
            assertThat(context).hasNotFailed().hasSingleBean(LiveSuggestionProvider.class);
            verifyNoInteractions(context.getBean(IngredientRepository.class));
        });
    }
}
