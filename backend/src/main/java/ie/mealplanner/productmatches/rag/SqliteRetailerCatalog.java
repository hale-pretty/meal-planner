package ie.mealplanner.productmatches.rag;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Loads the pre-embedded retailer product catalog from crawler/data/retailer-catalog.sqlite
 * into memory (~30 MB for 18k products) and persists LLM shortlist decisions in rag_cache.
 */
public class SqliteRetailerCatalog {
    private static final TypeReference<List<Integer>> INT_LIST_TYPE = new TypeReference<>() { };

    private final String jdbcUrl;
    private final ObjectMapper mapper;
    private final Map<String, List<EmbeddedProduct>> productsByRetailer;
    private final Map<String, CachedDecision> memoryCache = new ConcurrentHashMap<>();

    public record EmbeddedProduct(
            String retailerCode,
            String productUrl,
            String title,
            String category,
            LocalDate verifiedOn,
            float[] vector) { }

    public record CachedDecision(List<Integer> validIndices, String reason) { }

    public SqliteRetailerCatalog(Path sqlitePath, ObjectMapper mapper) {
        this.jdbcUrl = "jdbc:sqlite:" + sqlitePath.toAbsolutePath() + "?busy_timeout=5000";
        this.mapper = mapper;
        this.productsByRetailer = loadEmbeddedProducts();
    }

    public List<EmbeddedProduct> productsForRetailer(String retailerCode) {
        return productsByRetailer.getOrDefault(retailerCode, List.of());
    }

    public int totalEmbeddedProducts() {
        return productsByRetailer.values().stream().mapToInt(List::size).sum();
    }

    public Optional<CachedDecision> getCachedDecision(String ingredientCode, String retailerCode, String candidatesHash) {
        String key = ingredientCode + "\u0000" + retailerCode + "\u0000" + candidatesHash;
        CachedDecision mem = memoryCache.get(key);
        if (mem != null) {
            return Optional.of(mem);
        }
        String sql = "SELECT valid_indices, reason FROM rag_cache WHERE ingredient_code = ? AND retailer_code = ? AND candidates_hash = ?";
        try (Connection conn = DriverManager.getConnection(jdbcUrl);
             PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setString(1, ingredientCode);
            ps.setString(2, retailerCode);
            ps.setString(3, candidatesHash);
            try (ResultSet rs = ps.executeQuery()) {
                if (rs.next()) {
                    List<Integer> indices = mapper.readValue(rs.getString("valid_indices"), INT_LIST_TYPE);
                    CachedDecision found = new CachedDecision(List.copyOf(indices), rs.getString("reason"));
                    memoryCache.put(key, found);
                    return Optional.of(found);
                }
            }
        } catch (Exception ignored) {
            // Treat corrupt/unavailable cache entry as cache miss
        }
        return Optional.empty();
    }

    public synchronized void putCachedDecision(
            String ingredientCode, String retailerCode, String candidatesHash, CachedDecision decision) {
        String key = ingredientCode + "\u0000" + retailerCode + "\u0000" + candidatesHash;
        memoryCache.put(key, decision);
        String sql = """
                INSERT INTO rag_cache (ingredient_code, retailer_code, candidates_hash, valid_indices, reason, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT (ingredient_code, retailer_code, candidates_hash) DO UPDATE SET
                  valid_indices = excluded.valid_indices,
                  reason        = excluded.reason,
                  updated_at    = excluded.updated_at
                """;
        try (Connection conn = DriverManager.getConnection(jdbcUrl);
             PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setString(1, ingredientCode);
            ps.setString(2, retailerCode);
            ps.setString(3, candidatesHash);
            ps.setString(4, mapper.writeValueAsString(decision.validIndices()));
            ps.setString(5, decision.reason());
            ps.setString(6, Instant.now().toString());
            ps.executeUpdate();
        } catch (Exception ignored) {
            // In-memory cache still holds the decision if SQLite is read-only
        }
    }

    private Map<String, List<EmbeddedProduct>> loadEmbeddedProducts() {
        var byRetailer = new LinkedHashMap<String, List<EmbeddedProduct>>();
        try (Connection conn = DriverManager.getConnection(jdbcUrl);
             Statement st = conn.createStatement()) {
            st.execute("""
                    CREATE TABLE IF NOT EXISTS rag_cache (
                      ingredient_code TEXT NOT NULL,
                      retailer_code   TEXT NOT NULL,
                      candidates_hash TEXT NOT NULL,
                      valid_indices   TEXT NOT NULL,
                      reason          TEXT NOT NULL,
                      updated_at      TEXT NOT NULL,
                      PRIMARY KEY (ingredient_code, retailer_code, candidates_hash)
                    )
                    """);
            try (ResultSet rs = st.executeQuery("""
                    SELECT retailer_code, product_url, title, category, updated_at, embedding
                    FROM retailer_products
                    WHERE embedding IS NOT NULL
                    ORDER BY retailer_code, product_url
                    """)) {
                while (rs.next()) {
                    byte[] blob = rs.getBytes("embedding");
                    if (blob == null || blob.length == 0 || blob.length % 4 != 0) {
                        continue;
                    }
                    float[] vector = decodeLittleEndianFloats(blob);
                    String retailerCode = rs.getString("retailer_code");
                    LocalDate verifiedOn = parseIsoDateOrToday(rs.getString("updated_at"));
                    byRetailer.computeIfAbsent(retailerCode, k -> new ArrayList<>())
                            .add(new EmbeddedProduct(
                                    retailerCode,
                                    rs.getString("product_url"),
                                    rs.getString("title"),
                                    rs.getString("category"),
                                    verifiedOn,
                                    vector));
                }
            }
        } catch (SQLException exception) {
            throw new IllegalStateException("Failed to read retailer catalog SQLite database", exception);
        }

        var immutable = new LinkedHashMap<String, List<EmbeddedProduct>>();
        byRetailer.forEach((k, v) -> immutable.put(k, List.copyOf(v)));
        return Map.copyOf(immutable);
    }

    public static byte[] encodeLittleEndianFloats(float[] vector) {
        ByteBuffer buf = ByteBuffer.allocate(vector.length * 4).order(ByteOrder.LITTLE_ENDIAN);
        for (float v : vector) {
            buf.putFloat(v);
        }
        return buf.array();
    }

    public static float[] decodeLittleEndianFloats(byte[] blob) {
        FloatBuffer fb = ByteBuffer.wrap(blob).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer();
        float[] out = new float[fb.remaining()];
        fb.get(out);
        return out;
    }

    private static LocalDate parseIsoDateOrToday(String updatedAt) {
        if (updatedAt != null && updatedAt.length() >= 10) {
            try {
                return LocalDate.parse(updatedAt.substring(0, 10));
            } catch (Exception ignored) {
                return LocalDate.now();
            }
        }
        return LocalDate.now();
    }
}
