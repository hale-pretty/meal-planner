package ie.mealplanner.suggestions.live;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import static ie.mealplanner.suggestions.live.GenerationFailure.Category.RATE_LIMITED;

@Component
public final class LiveUsageLimiter {
    private final Clock clock;
    private final int perHour;
    private final int perDay;
    private Instant hour;
    private Instant day;
    private int dailyCount;
    private final Map<String, Integer> hourlyCounts = new HashMap<>();

    @org.springframework.beans.factory.annotation.Autowired
    public LiveUsageLimiter(
            @Value("${meal-planner.live.requests-per-ip-per-hour:5}") int perHour,
            @Value("${meal-planner.live.requests-per-day:20}") int perDay) {
        this(Clock.systemUTC(), perHour, perDay);
    }

    LiveUsageLimiter(Clock clock, int perHour, int perDay) {
        if (perHour <= 0 || perDay <= 0) throw new IllegalArgumentException("Live usage limits must be positive");
        this.clock = clock;
        this.perHour = perHour;
        this.perDay = perDay;
    }

    public synchronized void acquire(String address) {
        Instant now = clock.instant();
        Instant currentHour = now.truncatedTo(ChronoUnit.HOURS);
        Instant currentDay = now.truncatedTo(ChronoUnit.DAYS);
        if (!currentHour.equals(hour)) {
            hour = currentHour;
            hourlyCounts.clear();
        }
        if (!currentDay.equals(day)) {
            day = currentDay;
            dailyCount = 0;
        }
        long wait = 0;
        if (hourlyCounts.getOrDefault(address, 0) >= perHour) {
            wait = hour.plus(1, ChronoUnit.HOURS).getEpochSecond() - now.getEpochSecond();
        }
        if (dailyCount >= perDay) {
            wait = Math.max(wait, day.plus(1, ChronoUnit.DAYS).getEpochSecond() - now.getEpochSecond());
        }
        if (wait > 0) throw new GenerationFailure(RATE_LIMITED, wait);
        hourlyCounts.merge(address, 1, Integer::sum);
        dailyCount++;
    }
}
