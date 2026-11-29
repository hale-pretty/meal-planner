package ie.mealplanner.suggestions.live;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import ie.mealplanner.catalog.Ingredient;
import ie.mealplanner.catalog.IngredientRepository;
import java.net.InetSocketAddress;
import java.net.http.HttpClient;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.RestClient;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class LiveTransportCancellationTest {
    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void deadlineCancelsDelayedHttpRequestAndReleasesTheWorker(boolean sendHeaders) throws Exception {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        var received = new CountDownLatch(1);
        var releaseServer = new CountDownLatch(1);
        var workerFinished = new CountDownLatch(1);
        var calls = new AtomicInteger();
        server.createContext("/responses", exchange -> {
            calls.incrementAndGet();
            if (sendHeaders) exchange.sendResponseHeaders(200, 1000);
            received.countDown();
            try { releaseServer.await(3, TimeUnit.SECONDS); }
            catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            finally { exchange.close(); }
        });
        server.start();
        var repository = mock(IngredientRepository.class);
        var products = mock(ie.mealplanner.catalog.ProductRepository.class);
        when(products.findCoveredIngredientCodes()).thenReturn(java.util.Set.of("potato-fresh", "chicken-breast-raw", "milk-whole", "soy-sauce"));
        when(repository.findAllByOrderByNameAscCodeAsc()).thenReturn(List.of(new Ingredient("potato-fresh", "Potatoes", "fresh")));
        try (var http = HttpClient.newHttpClient()) {
            var client = new ResponsesRecipeClient(timeout -> {
                var factory = new JdkClientHttpRequestFactory(http);
                factory.setReadTimeout(timeout);
                return RestClient.builder().baseUrl("http://127.0.0.1:" + server.getAddress().getPort())
                        .requestFactory(factory).build();
            }, new ObjectMapper(), "mock-model");
            var actualProvider = new LiveSuggestionProvider(repository, client, products);
            var provider = mock(LiveSuggestionProvider.class);
            when(provider.suggest(any(), any())).thenAnswer(invocation -> {
                try { return actualProvider.suggest(invocation.getArgument(0), invocation.getArgument(1)); }
                finally { workerFinished.countDown(); }
            });
            var guard = new GuardedLiveGeneration(Optional.of(provider), new LiveUsageLimiter(5, 20));
            try {
                assertThatThrownBy(() -> guard.suggest(GuardedLiveGenerationTest.PREFERENCES, "local",
                        new GenerationContext(Duration.ofMillis(700))))
                        .isInstanceOfSatisfying(GenerationFailure.class,
                                failure -> assertThat(failure.category()).isEqualTo(GenerationFailure.Category.TIMEOUT));
                assertThat(received.await(1, TimeUnit.SECONDS)).isTrue();
                assertThat(workerFinished.await(2, TimeUnit.SECONDS)).isTrue();
                assertThat(calls.get()).isEqualTo(1);
            } finally { guard.close(); releaseServer.countDown(); }
        } finally { releaseServer.countDown(); server.stop(0); }
    }
}
