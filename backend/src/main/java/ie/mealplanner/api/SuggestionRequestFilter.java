package ie.mealplanner.api;

import ie.mealplanner.suggestions.live.GenerationContext;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
public class SuggestionRequestFilter extends OncePerRequestFilter {
    private static final Logger LOG = LoggerFactory.getLogger(SuggestionRequestFilter.class);

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !"POST".equals(request.getMethod()) || !(request.getContextPath() + "/api/v1/meal-suggestions").equals(request.getRequestURI());
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        var context = new GenerationContext();
        request.setAttribute(GenerationContext.ATTRIBUTE, context);
        response.setHeader("X-Request-ID", context.requestId.toString());
        long started = System.nanoTime();
        try {
            chain.doFilter(request, response);
        } finally {
            Object error = request.getAttribute("mealGenerationError");
            String category = error == null ? (response.getStatus() < 400 ? "SUCCESS" : "REQUEST_ERROR") : error.toString();
            LOG.info("meal_suggestions requestId={} status={} elapsedMs={} attempts={} validationFailures={} category={}",
                    context.requestId, response.getStatus(), (System.nanoTime() - started) / 1_000_000,
                    context.attempts.get(), context.validationFailures.get(), category);
        }
    }
}
