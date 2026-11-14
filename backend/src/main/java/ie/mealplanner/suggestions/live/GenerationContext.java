package ie.mealplanner.suggestions.live;

import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import static ie.mealplanner.suggestions.live.GenerationFailure.Category.TIMEOUT;

/** Shared by the servlet and its worker, including cancellation and attempt accounting. */
public final class GenerationContext {
    public static final String ATTRIBUTE = GenerationContext.class.getName();
    public final UUID requestId = UUID.randomUUID();
    public final AtomicInteger attempts = new AtomicInteger();
    public final AtomicInteger validationFailures = new AtomicInteger();
    private final long started = System.nanoTime();
    private final long budget;
    private volatile boolean cancelled;

    public GenerationContext() { this(Duration.ofSeconds(30)); }

    public GenerationContext(Duration timeout) { budget = timeout.toNanos(); }

    public Duration remaining() {
        long remaining = budget - (System.nanoTime() - started);
        if (cancelled || Thread.currentThread().isInterrupted() || remaining <= 0) {
            throw new GenerationFailure(TIMEOUT);
        }
        return Duration.ofNanos(remaining);
    }

    public void cancel() { cancelled = true; }
}
