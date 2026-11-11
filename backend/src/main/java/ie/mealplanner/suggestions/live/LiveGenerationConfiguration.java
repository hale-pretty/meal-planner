package ie.mealplanner.suggestions.live;

import java.net.http.HttpClient;
import java.time.Duration;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.RestClient;
import ie.mealplanner.catalog.IngredientRepository;

@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(name = "meal-planner.live.enabled", havingValue = "true")
public class LiveGenerationConfiguration {
    @Bean
    LiveSuggestionProvider liveSuggestionProvider(Environment environment, IngredientRepository ingredients,
            ObjectMapper mapper) {
        String key = required(environment, "meal-planner.live.api-key");
        String model = required(environment, "meal-planner.live.model");
        var factory = new JdkClientHttpRequestFactory(HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(5)).build());
        factory.setReadTimeout(Duration.ofSeconds(25));
        var client = RestClient.builder().baseUrl("https://api.openai.com/v1")
                .defaultHeader("Authorization", "Bearer " + key).requestFactory(factory).build();
        return new LiveSuggestionProvider(ingredients, new OpenAiRecipeClient(client, mapper, model));
    }

    private static String required(Environment environment, String property) {
        String value = environment.getProperty(property);
        if (value == null || value.isBlank()) {
            throw new IllegalStateException("Live generation requires " + property);
        }
        return value;
    }
}
