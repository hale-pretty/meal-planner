package ie.mealplanner.productmatches.rag;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtException;
import ai.onnxruntime.OrtSession;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.LongBuffer;
import java.nio.file.Path;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Local ONNX Runtime embedder for BAAI/bge-small-en-v1.5 (384-dim BERT WordPiece model)
 * matching @huggingface/transformers mean-pooling + L2 normalization with zero API key.
 */
public class OnnxQueryEmbedder implements QueryEmbedder, AutoCloseable {
    private static final int MAX_SEQ_LEN = 256;
    private static final int MAX_WORD_CHARS = 100;

    private final OrtEnvironment env;
    private final OrtSession session;
    private final Set<String> inputNames;
    private final Map<String, Integer> vocab;
    private final int clsId;
    private final int sepId;
    private final int unkId;

    public OnnxQueryEmbedder(Path modelDir, ObjectMapper mapper) {
        Path onnxPath = modelDir.resolve("onnx/model.onnx");
        Path tokenizerPath = modelDir.resolve("tokenizer.json");
        try {
            JsonNode tokRoot = mapper.readTree(tokenizerPath.toFile());
            JsonNode vocabNode = tokRoot.path("model").path("vocab");
            if (!vocabNode.isObject() || vocabNode.isEmpty()) {
                throw new IllegalStateException("Missing WordPiece vocab in " + tokenizerPath);
            }
            var map = new HashMap<String, Integer>(vocabNode.size());
            vocabNode.properties().forEach(e -> map.put(e.getKey(), e.getValue().intValue()));
            this.vocab = Map.copyOf(map);
            this.clsId = vocab.getOrDefault("[CLS]", 101);
            this.sepId = vocab.getOrDefault("[SEP]", 102);
            this.unkId = vocab.getOrDefault("[UNK]", 100);

            this.env = OrtEnvironment.getEnvironment();
            var opts = new OrtSession.SessionOptions();
            this.session = env.createSession(onnxPath.toAbsolutePath().toString(), opts);
            this.inputNames = Set.copyOf(session.getInputNames());
        } catch (IOException | OrtException exception) {
            throw new IllegalStateException("Failed to initialize ONNX embedder from " + modelDir, exception);
        }
    }

    @Override
    public float[] embed(String text) {
        long[] tokenIds = tokenize(text == null ? "" : text);
        int seqLen = tokenIds.length;
        long[] attentionMask = new long[seqLen];
        for (int i = 0; i < seqLen; i++) {
            attentionMask[i] = 1L;
        }
        long[] tokenTypeIds = new long[seqLen];
        long[] shape = new long[] { 1L, seqLen };

        var inputs = new LinkedHashMap<String, OnnxTensor>();
        try {
            inputs.put("input_ids", OnnxTensor.createTensor(env, LongBuffer.wrap(tokenIds), shape));
            if (inputNames.contains("attention_mask")) {
                inputs.put("attention_mask", OnnxTensor.createTensor(env, LongBuffer.wrap(attentionMask), shape));
            }
            if (inputNames.contains("token_type_ids")) {
                inputs.put("token_type_ids", OnnxTensor.createTensor(env, LongBuffer.wrap(tokenTypeIds), shape));
            }
            try (OrtSession.Result result = session.run(inputs)) {
                Object val = result.get(0).getValue();
                float[][] tokenVectors = extractTokenVectors(val);
                return meanPoolAndNormalize(tokenVectors, attentionMask);
            }
        } catch (OrtException exception) {
            throw new IllegalStateException("ONNX embedding inference failed", exception);
        } finally {
            for (OnnxTensor tensor : inputs.values()) {
                tensor.close();
            }
        }
    }

    private static float[][] extractTokenVectors(Object value) {
        if (value instanceof float[][][] batch3d && batch3d.length > 0) {
            return batch3d[0];
        }
        if (value instanceof float[][] pooled2d) {
            return pooled2d;
        }
        throw new IllegalStateException("Unexpected ONNX output tensor type: " + value.getClass());
    }

    private static float[] meanPoolAndNormalize(float[][] tokenVectors, long[] attentionMask) {
        int dim = tokenVectors[0].length;
        float[] sum = new float[dim];
        float count = 0f;
        int limit = Math.min(tokenVectors.length, attentionMask.length);
        for (int t = 0; t < limit; t++) {
            if (attentionMask[t] == 0L) continue;
            float[] row = tokenVectors[t];
            for (int d = 0; d < dim; d++) {
                sum[d] += row[d];
            }
            count += 1f;
        }
        if (count > 0f) {
            for (int d = 0; d < dim; d++) {
                sum[d] /= count;
            }
        }
        double normSq = 0.0;
        for (float v : sum) {
            normSq += (double) v * v;
        }
        if (normSq > 0.0) {
            float inv = (float) (1.0 / Math.sqrt(normSq));
            for (int d = 0; d < dim; d++) {
                sum[d] *= inv;
            }
        }
        return sum;
    }

    long[] tokenize(String text) {
        String normalized = Normalizer.normalize(text, Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "")
                .toLowerCase(Locale.ROOT);

        List<String> basicTokens = basicTokenize(normalized);
        List<Integer> ids = new ArrayList<>();
        ids.add(clsId);

        for (String word : basicTokens) {
            if (ids.size() >= MAX_SEQ_LEN - 1) break;
            if (word.length() > MAX_WORD_CHARS) {
                ids.add(unkId);
                continue;
            }
            int start = 0;
            boolean bad = false;
            List<Integer> subIds = new ArrayList<>();
            while (start < word.length()) {
                int end = word.length();
                Integer found = null;
                while (start < end) {
                    String substr = start == 0 ? word.substring(start, end) : "##" + word.substring(start, end);
                    found = vocab.get(substr);
                    if (found != null) break;
                    end -= 1;
                }
                if (found == null) {
                    bad = true;
                    break;
                }
                subIds.add(found);
                start = end;
            }
            if (bad) {
                ids.add(unkId);
            } else {
                for (Integer sub : subIds) {
                    if (ids.size() >= MAX_SEQ_LEN - 1) break;
                    ids.add(sub);
                }
            }
        }
        ids.add(sepId);

        long[] out = new long[ids.size()];
        for (int i = 0; i < ids.size(); i++) {
            out[i] = ids.get(i);
        }
        return out;
    }

    private static List<String> basicTokenize(String text) {
        List<String> tokens = new ArrayList<>();
        StringBuilder current = new StringBuilder();
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (Character.isWhitespace(c) || Character.isISOControl(c)) {
                if (!current.isEmpty()) {
                    tokens.add(current.toString());
                    current.setLength(0);
                }
            } else if (isBertPunctuation(c)) {
                if (!current.isEmpty()) {
                    tokens.add(current.toString());
                    current.setLength(0);
                }
                tokens.add(String.valueOf(c));
            } else {
                current.append(c);
            }
        }
        if (!current.isEmpty()) {
            tokens.add(current.toString());
        }
        return tokens;
    }

    private static boolean isBertPunctuation(char c) {
        if ((c >= 33 && c <= 47) || (c >= 58 && c <= 64) || (c >= 91 && c <= 96) || (c >= 123 && c <= 126)) {
            return true;
        }
        int type = Character.getType(c);
        return type == Character.CONNECTOR_PUNCTUATION
                || type == Character.DASH_PUNCTUATION
                || type == Character.START_PUNCTUATION
                || type == Character.END_PUNCTUATION
                || type == Character.INITIAL_QUOTE_PUNCTUATION
                || type == Character.FINAL_QUOTE_PUNCTUATION
                || type == Character.OTHER_PUNCTUATION;
    }

    @Override
    public void close() {
        try {
            session.close();
        } catch (OrtException ignored) { }
    }
}
