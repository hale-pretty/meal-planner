package ie.mealplanner.suggestions.live;

import com.fasterxml.jackson.databind.ObjectMapper;
import ie.mealplanner.catalog.IngredientRepository;
import ie.mealplanner.catalog.ProductRepository;
import java.net.http.HttpClient;
import java.time.Duration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(name = "meal-planner.live.enabled", havingValue = "true")
public class LiveGenerationConfiguration {
    @Bean
    LiveSuggestionProvider liveSuggestionProvider(Environment environment, IngredientRepository ingredients,
            ObjectMapper mapper, RestClient.Builder restClients, ProductRepository products) {
        String provider = required(environment, "meal-planner.live.provider");
        String prefix;
        String baseUrl;
        switch (provider) {
            case "openai" -> {
                prefix = "meal-planner.live";
                baseUrl = "https://api.openai.com/v1";
            }
            case "deepseek" -> {
                prefix = "meal-planner.live.deepseek";
                baseUrl = "https://api.deepseek.com";
            }
            default -> throw new IllegalStateException("Set meal-planner.live.provider to openai or deepseek");
        }
        String key = required(environment, prefix + ".api-key");
        String model = required(environment, prefix + ".model");
        var http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
        var factory = new JdkClientHttpRequestFactory(http);
        factory.setReadTimeout(Duration.ofSeconds(25));
        var client = restClients.clone()
                .baseUrl(baseUrl)
                .defaultHeader("Authorization", "Bearer " + key)
                .requestFactory(factory)
                .build();
        return new LiveSuggestionProvider(ingredients, new ResponsesRecipeClient(client, mapper, model), products);
    }

    private static String required(Environment environment, String property) {
        String value = environment.getProperty(property);
        if (value == null || value.isBlank()) {
            throw new IllegalStateException("Live generation requires " + property);
        }
        return value;
    }
}
