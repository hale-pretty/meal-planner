package ie.mealplanner.suggestions.live;

import java.time.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.*;

class LiveUsageLimiterTest {
    private static class MutableClock extends Clock {
        Instant now = Instant.parse("2026-11-11T12:30:00Z");
        public ZoneId getZone() { return ZoneOffset.UTC; }
        public Clock withZone(ZoneId zone) { return this; }
        public Instant instant() { return now; }
    }

    @Test void hourlyWindowsExpireAndDailyQuotaRemainsAcrossHours() {
        var clock = new MutableClock();
        var limiter = new LiveUsageLimiter(clock, 1, 3);
        limiter.acquire("a");
        assertThatThrownBy(() -> limiter.acquire("a")).isInstanceOfSatisfying(GenerationFailure.class,
                error -> assertThat(error.retryAfterSeconds()).isEqualTo(1800));
        limiter.acquire("b"); // rejected requests did not consume the daily quota
        clock.now = Instant.parse("2026-11-11T13:00:00Z");
        limiter.acquire("a");
        assertThatThrownBy(() -> limiter.acquire("c")).isInstanceOfSatisfying(GenerationFailure.class,
                error -> assertThat(error.retryAfterSeconds()).isEqualTo(11 * 3600));
        clock.now = Instant.parse("2026-11-12T00:00:00Z");
        limiter.acquire("a");
    }

    @Test void concurrentAdmissionCannotExceedGlobalQuota() throws Exception {
        var limiter = new LiveUsageLimiter(new MutableClock(), 5, 4);
        var admitted = new AtomicInteger();
        try (var workers = Executors.newFixedThreadPool(10)) {
            var tasks = new java.util.ArrayList<Future<?>>();
            for (int i = 0; i < 40; i++) {
                String address = "address-" + i;
                tasks.add(workers.submit(() -> {
                    try { limiter.acquire(address); admitted.incrementAndGet(); }
                    catch (GenerationFailure failure) {
                        assertThat(failure.category()).isEqualTo(GenerationFailure.Category.RATE_LIMITED);
                    }
                }));
            }
            for (var task : tasks) task.get();
        }
        assertThat(admitted.get()).isEqualTo(4);
    }

    @Test void rejectsNonpositiveConfiguration() {
        assertThatIllegalArgumentException().isThrownBy(() -> new LiveUsageLimiter(0, 20));
        assertThatIllegalArgumentException().isThrownBy(() -> new LiveUsageLimiter(5, -1));
    }
}
