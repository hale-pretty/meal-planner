package ie.mealplanner.productmatches.rag;

import ie.mealplanner.catalog.PackUnit;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Locale;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Deterministic retail pack parser enforcing strict base-unit compatibility (G, ML, EACH),
 * converting kg -> G and L/ltr/litre -> ML, and rejecting > 5000g/ml wholesale catering tubs.
 */
public final class ProductPackParser {
    private static final BigDecimal MAX_RETAIL_PACK = new BigDecimal("5000");

    private static final Pattern LIQUID_VOL_RE =
            Pattern.compile("(?<![0-9.])(\\d+(?:\\.\\d+)?)\\s*(ml|l|ltr|litres?|liters?)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern BOX_OF_RE =
            Pattern.compile("\\bbox\\s+of\\s+(\\d+)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern PIECE_PACK_RE =
            Pattern.compile("(?<![0-9.])(\\d+)\\s*(?:pack|pk|pcs?|pieces?)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern FILLETS_COUNT_RE =
            Pattern.compile("(?<![0-9.])(\\d+)\\s+(?:boneless\\s+|skinless\\s+|fresh\\s+|frozen\\s+|irish\\s+)*[a-z]+\\s+fillets?\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern LOOSE_RE =
            Pattern.compile("\\bloose\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern MASS_ONLY_RE =
            Pattern.compile("(?<![0-9.])(\\d+(?:\\.\\d+)?)\\s*(kg|g)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern MULTI_METRIC_RE =
            Pattern.compile("(?<![a-z0-9.])(\\d+)\\s*[xX]\\s*(\\d+(?:\\.\\d+)?)\\s*(kg|g|ml|l|ltr|litres?|liters?)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern SINGLE_METRIC_RE =
            Pattern.compile("(?<![0-9.])(\\d+(?:\\.\\d+)?)\\s*(kg|g|ml|l|ltr|litres?|liters?)\\b", Pattern.CASE_INSENSITIVE);

    public record ParsedPack(BigDecimal packQuantity, PackUnit packUnit, String packLabel) { }

    private ProductPackParser() { }

    public static Optional<ParsedPack> parse(String rawTitle, PackUnit expectedUnit) {
        if (rawTitle == null || expectedUnit == null) {
            return Optional.empty();
        }
        String ascii = rawTitle.replaceAll("[^\\x20-\\x7E]+", " ").replaceAll("\\s+", " ").trim();
        if (ascii.isEmpty()) {
            return Optional.empty();
        }

        if (expectedUnit == PackUnit.EACH) {
            if (LIQUID_VOL_RE.matcher(ascii).find()) {
                return Optional.empty();
            }
            Matcher box = BOX_OF_RE.matcher(ascii);
            if (box.find()) {
                int count = Integer.parseInt(box.group(1));
                if (count > 0) {
                    return Optional.of(new ParsedPack(BigDecimal.valueOf(count), PackUnit.EACH, "Box of " + count));
                }
            }
            Matcher pack = PIECE_PACK_RE.matcher(ascii);
            if (!pack.find()) {
                pack = FILLETS_COUNT_RE.matcher(ascii);
            } else {
                pack.reset();
                pack.find();
            }
            if (pack.hasMatch()) {
                int count = Integer.parseInt(pack.group(1));
                if (count > 0) {
                    String label = count == 1 ? "1 each" : count + " pack";
                    return Optional.of(new ParsedPack(BigDecimal.valueOf(count), PackUnit.EACH, label));
                }
            }
            if (LOOSE_RE.matcher(ascii).find()) {
                return Optional.of(new ParsedPack(null, null, "Loose, sold by weight"));
            }
            Matcher mass = MASS_ONLY_RE.matcher(ascii);
            if (mass.find()) {
                return Optional.of(new ParsedPack(null, null,
                        mass.group(1) + " " + mass.group(2).toLowerCase(Locale.ROOT) + " pack (check piece count)"));
            }
            return Optional.of(new ParsedPack(BigDecimal.ONE, PackUnit.EACH, "1 each"));
        }

        Matcher multi = MULTI_METRIC_RE.matcher(ascii);
        if (multi.find()) {
            BigDecimal count = new BigDecimal(multi.group(1));
            BigDecimal amount = new BigDecimal(multi.group(2));
            String rawU = multi.group(3).toLowerCase(Locale.ROOT);
            PackUnit unit = (rawU.equals("g") || rawU.equals("kg")) ? PackUnit.G : PackUnit.ML;
            if (unit != expectedUnit) {
                return Optional.empty();
            }
            BigDecimal factor = (rawU.equals("kg") || rawU.startsWith("l")) ? new BigDecimal("1000") : BigDecimal.ONE;
            BigDecimal total = count.multiply(amount).multiply(factor).setScale(3, RoundingMode.HALF_UP).stripTrailingZeros();
            if (total.compareTo(BigDecimal.ZERO) <= 0 || total.compareTo(MAX_RETAIL_PACK) > 0) {
                return Optional.empty();
            }
            String displayU = rawU.equals("ltr") ? "l" : rawU;
            return Optional.of(new ParsedPack(new BigDecimal(total.toPlainString()), unit,
                    multi.group(1) + " x " + multi.group(2) + " " + displayU));
        }

        Matcher single = SINGLE_METRIC_RE.matcher(ascii);
        if (single.find()) {
            BigDecimal amount = new BigDecimal(single.group(1));
            String rawU = single.group(2).toLowerCase(Locale.ROOT);
            PackUnit unit = (rawU.equals("g") || rawU.equals("kg")) ? PackUnit.G : PackUnit.ML;
            if (unit != expectedUnit) {
                return Optional.empty();
            }
            BigDecimal factor = (rawU.equals("kg") || rawU.startsWith("l")) ? new BigDecimal("1000") : BigDecimal.ONE;
            BigDecimal total = amount.multiply(factor).setScale(3, RoundingMode.HALF_UP).stripTrailingZeros();
            if (total.compareTo(BigDecimal.ZERO) <= 0 || total.compareTo(MAX_RETAIL_PACK) > 0) {
                return Optional.empty();
            }
            BigDecimal cleanTotal = new BigDecimal(total.toPlainString());
            return Optional.of(new ParsedPack(cleanTotal, unit, formatSingleLabel(cleanTotal, unit)));
        }

        Matcher unweighedCount = BOX_OF_RE.matcher(ascii);
        if (!unweighedCount.find()) {
            unweighedCount = PIECE_PACK_RE.matcher(ascii);
            if (unweighedCount.find()) {
                int count = Integer.parseInt(unweighedCount.group(1));
                if (count > 0) {
                    return Optional.of(new ParsedPack(null, null, count + " pack (sold without fixed weight)"));
                }
            }
        } else {
            int count = Integer.parseInt(unweighedCount.group(1));
            if (count > 0) {
                return Optional.of(new ParsedPack(null, null, count + " pack (sold without fixed weight)"));
            }
        }

        if (LOOSE_RE.matcher(ascii).find()) {
            return Optional.of(new ParsedPack(null, null, "Loose, sold by weight"));
        }

        return Optional.empty();
    }

    private static String formatSingleLabel(BigDecimal total, PackUnit unit) {
        BigDecimal thousand = new BigDecimal("1000");
        boolean exactThousandMultiple = total.compareTo(thousand) >= 0
                && total.remainder(thousand).compareTo(BigDecimal.ZERO) == 0;
        if (unit == PackUnit.G) {
            return exactThousandMultiple
                    ? total.divideToIntegralValue(thousand).toPlainString() + " kg"
                    : total.toPlainString() + " g";
        }
        if (exactThousandMultiple) {
            BigDecimal litres = total.divideToIntegralValue(thousand);
            return litres.toPlainString() + (litres.compareTo(BigDecimal.ONE) == 0 ? " litre" : " litres");
        }
        return total.toPlainString() + " ml";
    }
}
