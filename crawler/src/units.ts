import type { BaseUnit } from './schema.js';

export type ParsedUnitResult =
  | { kind: 'skip' }
  | { kind: 'invalid' }
  | { kind: 'ok'; quantity: number; unit: BaseUnit; itemName: string; note: string | null };

const NON_METRIC_WORDS =
  /(?<![a-z])(?:tsp|tsps|teaspoons?|tbsp|tbsps|tablespoons?|cups?|oz|ounces?|fl\.?\s*oz|lbs?|pounds?|pints?|quarts?|gallons?|handfuls?|pinch(?:es)?|dash(?:es)?|bunch(?:es)?|sprigs?|cloves?|sticks?|slices?|tins?|cans?|packs?|packets?|sachets?|pots?|jars?|bottles?|tubs?|cubes?|sheets?|nests?|rashers?|pods?|wedges?|pieces?|thumbs?|cm|inch(?:es)?)\b/i;

const FRACTION_CHARS = /[¼½¾⅓⅔⅛]/;

function roundMetric(value: number): number {
  return Number(value.toFixed(3));
}

function normalizeMetricUnit(rawUnit: string, value: number): { quantity: number; unit: 'G' | 'ML' } | null {
  const u = rawUnit.toLowerCase();
  if (u === 'g' || u === 'gram' || u === 'grams') return { quantity: roundMetric(value), unit: 'G' };
  if (u === 'kg' || u === 'kilogram' || u === 'kilograms') return { quantity: roundMetric(value * 1000), unit: 'G' };
  if (u === 'mg') return { quantity: roundMetric(value / 1000), unit: 'G' };
  if (u === 'ml' || u === 'millilitre' || u === 'millilitres' || u === 'milliliter' || u === 'milliliters') {
    return { quantity: roundMetric(value), unit: 'ML' };
  }
  if (u === 'l' || u === 'ltr' || u === 'litre' || u === 'litres' || u === 'liter' || u === 'liters') {
    return { quantity: roundMetric(value * 1000), unit: 'ML' };
  }
  return null;
}

/**
 * Deterministically parses a Gousto ingredient label + clean name + 2-serving box multiplier.
 * Strictly accepts G, ML, and integer EACH; marks any non-metric or unquantified line invalid.
 */
export function parseIngredientLabel(
  rawLabel: string,
  cleanFieldName?: string,
  inBox?: number,
): ParsedUnitResult {
  const label = rawLabel.replace(/\u00a0/g, ' ').trim().replace(/\s+/g, ' ');
  if (!label || /\bx0$/i.test(label) || inBox === 0) {
    return { kind: 'skip' };
  }
  if (/^(?:\d+(?:\.\d+)?\s*(?:ml|l)\s+)?(?:boiling\s+|warm\s+|cold\s+|hot\s+)?water$/i.test(label)) {
    return { kind: 'skip' };
  }

  const trailingMultMatch = label.match(/\s+x(\d+)$/i);
  const explicitMult = trailingMultMatch ? Number(trailingMultMatch[1]) : null;
  const withoutMult = trailingMultMatch ? label.slice(0, -trailingMultMatch[0].length).trim() : label;

  // 1. Parenthetical metric quantity, e.g. "Finely chopped tomatoes (390g)", "Tomato paste (16g) x2"
  const parenMetric = withoutMult.match(
    /\((?:about\s+|around\s+|approx\.?\s*)?(\d+(?:\.\d+)?)\s*(kg|g|mg|ml|l|ltr|grams?|kilograms?|millilitres?|milliliters?|litres?|liters?)\)/i,
  );
  if (parenMetric) {
    const baseVal = Number(parenMetric[1]);
    const mult = explicitMult ?? (inBox && inBox > 1 ? inBox : 1);
    const metric = normalizeMetricUnit(parenMetric[2], baseVal * mult);
    if (metric && metric.quantity > 0) {
      const outside = withoutMult.replace(parenMetric[0], '').replace(/\s+/g, ' ').trim();
      const itemName = (cleanFieldName?.trim() || outside)
        .replace(/^[\d¼½¾⅓⅔⅛/.\s]+(?:pots?|tins?|cans?|packs?|sachets?|tbsp|tsp)\s+(?:of\s+)?/i, '')
        .trim();
      const note =
        mult > 1
          ? `${mult} x ${parenMetric[1]}${parenMetric[2].toLowerCase()}`
          : outside.toLowerCase() !== itemName.toLowerCase() && outside
            ? outside
            : null;
      return { kind: 'ok', quantity: metric.quantity, unit: metric.unit, itemName, note };
    }
  }

  // 2. Leading metric quantity, e.g. "250g British beef mince", "8ml soy sauce"
  const leadingMetric = withoutMult.match(
    /^(\d+(?:\.\d+)?)\s*(kg|g|mg|ml|l|ltr|grams?|kilograms?|millilitres?|milliliters?|litres?|liters?)\b\s*(?:of\s+)?(.+)$/i,
  );
  if (leadingMetric) {
    const metric = normalizeMetricUnit(leadingMetric[2], Number(leadingMetric[1]));
    if (metric && metric.quantity > 0) {
      const rest = leadingMetric[3].trim();
      const [head, ...prepParts] = rest.split(',');
      const itemName = cleanFieldName?.trim() || head.trim();
      const prepNote = prepParts.join(',').trim() || null;
      return { kind: 'ok', quantity: metric.quantity, unit: metric.unit, itemName, note: prepNote };
    }
  }

  // 3. Reject fractional quantities, non-metric unit words, or unquantified seasonings
  if (
    FRACTION_CHARS.test(withoutMult) ||
    /^\d+\s*\/\s*\d+/.test(withoutMult) ||
    /^\d+\.\d+/.test(withoutMult) ||
    NON_METRIC_WORDS.test(withoutMult) ||
    /^(?:to taste\b|pinch\b|drizzle\b)/i.test(withoutMult) ||
    /\bto taste$/i.test(withoutMult)
  ) {
    return { kind: 'invalid' };
  }

  // 4. Whole-integer count ("2 brioche buns", "Red pepper", "Tomato x2")
  const leadingCount = withoutMult.match(/^(\d+)\s+(.+)$/);
  if (leadingCount) {
    const count = Number(leadingCount[1]);
    if (!Number.isInteger(count) || count <= 0) return { kind: 'invalid' };
    const [head, ...prepParts] = leadingCount[2].split(',');
    const itemName = cleanFieldName?.trim() || head.trim();
    const note = prepParts.join(',').trim() || null;
    return { kind: 'ok', quantity: count, unit: 'EACH', itemName, note };
  }

  const countFromBox = explicitMult ?? inBox;
  if (countFromBox !== undefined && Number.isInteger(countFromBox) && countFromBox > 0 && /^[a-zA-Z]/.test(withoutMult)) {
    const itemName = cleanFieldName?.trim() || withoutMult;
    return { kind: 'ok', quantity: countFromBox, unit: 'EACH', itemName, note: null };
  }

  return { kind: 'invalid' };
}
