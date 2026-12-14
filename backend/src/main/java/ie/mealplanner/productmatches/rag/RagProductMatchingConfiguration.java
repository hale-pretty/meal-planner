package ie.mealplanner.productmatches.rag;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.http.HttpClient;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Locale;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.lang.Nullable;
import org.springframework.web.client.RestClient;

@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(name = "meal-planner.rag.enabled", havingValue = "true")
public class RagProductMatchingConfiguration {
    private static final Logger log = LoggerFactory.getLogger(RagProductMatchingConfiguration.class);

    @Bean
    @Nullable
    RagProductMatcher ragProductMatcher(
            Environment env, ObjectMapper mapper, RestClient.Builder restClients) {
        Path sqlitePath = resolveExistingPath(
                env.getProperty("meal-planner.rag.catalog-db-path", "../crawler/data/retailer-catalog.sqlite"),
                "crawler/data/retailer-catalog.sqlite");
        Path modelDir = resolveExistingPath(
                env.getProperty("meal-planner.rag.model-dir", "../crawler/.cache/models/Xenova/bge-small-en-v1.5"),
                "crawler/.cache/models/Xenova/bge-small-en-v1.5");

        if (sqlitePath == null || modelDir == null || !Files.exists(modelDir.resolve("onnx/model.onnx"))) {
            log.info("RAG product matching inactive (SQLite catalog or ONNX model not found); using static catalog.");
            return null;
        }

        ChatProviderConfig chat = resolveChatProvider(env);
        if (chat == null) {
            log.info("RAG product matching inactive (no DEEPSEEK_API_KEY or OPENAI_API_KEY configured); using static catalog.");
            return null;
        }

        var http = HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(Duration.ofSeconds(5))
                .build();
        var factory = new JdkClientHttpRequestFactory(http);
        factory.setReadTimeout(Duration.ofSeconds(90));
        RestClient client = restClients.clone()
                .baseUrl(chat.baseUrl())
                .defaultHeader("Authorization", "Bearer " + chat.apiKey())
                .requestFactory(factory)
                .build();

        SqliteRetailerCatalog catalog = new SqliteRetailerCatalog(sqlitePath, mapper);
        OnnxQueryEmbedder embedder = new OnnxQueryEmbedder(modelDir, mapper);
        ChatCompletionsCulinarySelector selector = new ChatCompletionsCulinarySelector(client, mapper, chat.model());
        String defaultPreference = nonBlankOrDefault(
                env.getProperty("meal-planner.rag.shopper-preference"),
                RagCulinarySelector.DEFAULT_SHOPPER_PREFERENCE);
        log.info("RAG shopping assistant active with {} embedded retailer products (baseUrl={}, model={}).",
                catalog.totalEmbeddedProducts(), chat.baseUrl(), chat.model());
        return new RagProductMatcher(catalog, embedder, selector, defaultPreference, 15);
    }

    private record ChatProviderConfig(String baseUrl, String apiKey, String model) { }

    private static ChatProviderConfig resolveChatProvider(Environment env) {
        String preferred = env.getProperty("meal-planner.live.provider", "").trim().toLowerCase(Locale.ROOT);
        String deepseekKey = env.getProperty("meal-planner.live.deepseek.api-key", "").trim();
        String openaiKey = env.getProperty("meal-planner.live.api-key", "").trim();
        String modelOverride = env.getProperty("meal-planner.rag.chat-model", "").trim();

        if (("deepseek".equals(preferred) && !deepseekKey.isEmpty()) || (openaiKey.isEmpty() && !deepseekKey.isEmpty())) {
            String model = !modelOverride.isEmpty() ? modelOverride : "deepseek-chat";
            return new ChatProviderConfig("https://api.deepseek.com", deepseekKey, model);
        }
        if (!openaiKey.isEmpty()) {
            String liveModel = nonBlankOrDefault(env.getProperty("meal-planner.live.model"), "gpt-4o-mini");
            String model = !modelOverride.isEmpty()
                    ? modelOverride
                    : (isReasoningModel(liveModel) ? "gpt-4o-mini" : liveModel);
            return new ChatProviderConfig("https://api.openai.com/v1", openaiKey, model);
        }
        return null;
    }

    private static boolean isReasoningModel(String model) {
        String m = model.trim().toLowerCase(Locale.ROOT);
        return m.contains("reasoner")
                || m.startsWith("gpt-5")
                || m.startsWith("o1")
                || m.startsWith("o3")
                || m.startsWith("o4");
    }

    private static String nonBlankOrDefault(String value, String fallback) {
        return (value != null && !value.isBlank()) ? value.trim() : fallback;
    }

    private static Path resolveExistingPath(String configured, String repoRootFallback) {
        Path p1 = Path.of(configured);
        if (Files.exists(p1)) return p1;
        Path p2 = Path.of(repoRootFallback);
        if (Files.exists(p2)) return p2;
        return null;
    }
}
