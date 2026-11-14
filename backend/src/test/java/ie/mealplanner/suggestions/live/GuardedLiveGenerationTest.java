package ie.mealplanner.suggestions.live;

import ie.mealplanner.preferences.*;
import ie.mealplanner.suggestions.MealSuggestionsResponse;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static ie.mealplanner.suggestions.live.GenerationFailure.Category.*;

class GuardedLiveGenerationTest {
    static final PreferenceRequest PREFERENCES = new PreferenceRequest(Cuisine.ANY, MealType.DINNER, 2, 30, Diet.NONE, List.of(), null);

    @Test void disabledProviderFailsWithoutConsumingQuota() {
        var limiter = mock(LiveUsageLimiter.class);
        var service = new GuardedLiveGeneration(Optional.empty(), limiter);
        try {
            assertThat(service.defaultMode()).isEqualTo("sample");
            assertThatThrownBy(() -> service.suggest(PREFERENCES, "a", new GenerationContext()))
                    .isInstanceOfSatisfying(GenerationFailure.class, e -> assertThat(e.category()).isEqualTo(UNAVAILABLE));
            verifyNoInteractions(limiter);
        } finally { service.close(); }
    }

    @Test void quotasApplyBeforeProviderAndFailuresConsumeOneGeneration() {
        var provider = mock(LiveSuggestionProvider.class);
        when(provider.suggest(any(), any())).thenThrow(new GenerationFailure(PROVIDER_FAILURE));
        var service = new GuardedLiveGeneration(Optional.of(provider), new LiveUsageLimiter(1, 20));
        try {
            assertThatThrownBy(() -> service.suggest(PREFERENCES, "a", new GenerationContext()))
                    .isInstanceOfSatisfying(GenerationFailure.class, e -> assertThat(e.category()).isEqualTo(PROVIDER_FAILURE));
            assertThatThrownBy(() -> service.suggest(PREFERENCES, "a", new GenerationContext()))
                    .isInstanceOfSatisfying(GenerationFailure.class, e -> assertThat(e.category()).isEqualTo(RATE_LIMITED));
            verify(provider, times(1)).suggest(any(), any());
        } finally { service.close(); }
    }

    @Test void deadlineInterruptsWorkerAndDiscardsLateResult() throws Exception {
        var interrupted = new CountDownLatch(1);
        var provider = mock(LiveSuggestionProvider.class);
        when(provider.suggest(any(), any())).thenAnswer(invocation -> {
            try { Thread.sleep(10_000); }
            catch (InterruptedException expected) { interrupted.countDown(); }
            return new MealSuggestionsResponse("live", "late", List.of());
        });
        var service = new GuardedLiveGeneration(Optional.of(provider), new LiveUsageLimiter(5, 20));
        try {
            assertThatThrownBy(() -> service.suggest(PREFERENCES, "a", new GenerationContext(Duration.ofMillis(150))))
                    .isInstanceOfSatisfying(GenerationFailure.class, e -> assertThat(e.category()).isEqualTo(TIMEOUT));
            assertThat(interrupted.await(2, TimeUnit.SECONDS)).isTrue();
        } finally { service.close(); }
    }

    @Test void saturatedWorkersRejectWithoutQuotaCharge() throws Exception {
        var started = new CountDownLatch(2);
        var release = new CountDownLatch(1);
        var provider = mock(LiveSuggestionProvider.class);
        var limiter = mock(LiveUsageLimiter.class);
        when(provider.suggest(any(), any())).thenAnswer(invocation -> {
            started.countDown();
            release.await();
            return new MealSuggestionsResponse("live", "ok", List.of());
        });
        var service = new GuardedLiveGeneration(Optional.of(provider), limiter);
        try (var callers = Executors.newFixedThreadPool(2)) {
            var a = callers.submit(() -> service.suggest(PREFERENCES, "a", new GenerationContext()));
            var b = callers.submit(() -> service.suggest(PREFERENCES, "b", new GenerationContext()));
            try {
                assertThat(started.await(2, TimeUnit.SECONDS)).isTrue();
                assertThatThrownBy(() -> service.suggest(PREFERENCES, "c", new GenerationContext()))
                        .isInstanceOfSatisfying(GenerationFailure.class, e -> assertThat(e.category()).isEqualTo(BUSY));
                verify(limiter, times(2)).acquire(any());
            } finally { release.countDown(); }
            a.get(); b.get();
        } finally { service.close(); }
    }
}
