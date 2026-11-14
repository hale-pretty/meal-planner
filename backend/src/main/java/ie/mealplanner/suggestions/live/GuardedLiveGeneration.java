package ie.mealplanner.suggestions.live;

import ie.mealplanner.preferences.PreferenceRequest;
import ie.mealplanner.suggestions.MealSuggestionsResponse;
import jakarta.annotation.PreDestroy;
import java.util.Optional;
import java.util.concurrent.*;
import org.springframework.stereotype.Service;
import static ie.mealplanner.suggestions.live.GenerationFailure.Category.*;

@Service
public final class GuardedLiveGeneration {
    private final Optional<LiveSuggestionProvider> provider;
    private final LiveUsageLimiter limiter;
    private final ExecutorService workers = new ThreadPoolExecutor(2, 2, 0, TimeUnit.SECONDS,
            new SynchronousQueue<>(), Thread.ofPlatform().name("meal-generation-", 0).factory());

    public GuardedLiveGeneration(Optional<LiveSuggestionProvider> provider, LiveUsageLimiter limiter) {
        this.provider = provider;
        this.limiter = limiter;
    }

    public String defaultMode() { return provider.isPresent() ? "live" : "sample"; }

    public MealSuggestionsResponse suggest(PreferenceRequest preferences, String address, GenerationContext context) {
        var live = provider.orElseThrow(() -> new GenerationFailure(UNAVAILABLE));
        Future<MealSuggestionsResponse> task;
        try {
            context.remaining();
            task = workers.submit(() -> {
                context.remaining();
                limiter.acquire(address);
                return live.suggest(preferences, context);
            });
        } catch (RejectedExecutionException exception) {
            throw new GenerationFailure(BUSY);
        }
        try {
            var result = task.get(context.remaining().toNanos(), TimeUnit.NANOSECONDS);
            context.remaining();
            return result;
        } catch (TimeoutException | InterruptedException exception) {
            context.cancel();
            task.cancel(true);
            if (exception instanceof InterruptedException) Thread.currentThread().interrupt();
            throw new GenerationFailure(TIMEOUT);
        } catch (GenerationFailure failure) {
            context.cancel();
            task.cancel(true);
            throw failure;
        } catch (ExecutionException exception) {
            if (exception.getCause() instanceof RuntimeException failure) throw failure;
            throw new GenerationFailure(PROVIDER_FAILURE);
        }
    }

    @PreDestroy
    public void close() { workers.shutdownNow(); }
}
