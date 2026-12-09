import type { BaseUnit } from './schema.js';

export type RawMeasureKind =
  | 'exact_metric'
  | 'spoon'
  | 'pinch'
  | 'clove'
  | 'pod'
  | 'tin'
  | 'cube'
  | 'nest'
  | 'small_pack'
  | 'herb_bunch'
  | 'stalk'
  | 'slice'
  | 'imperial'
  | 'piece';

export type ParsedUnitResult =
  | { kind: 'skip' }
  | { kind: 'invalid' }
  | {
      kind: 'ok';
      quantity: number;
      unit: BaseUnit;
      itemName: string;
      note: string | null;
      rawKind?: RawMeasureKind;
      rawCount?: number;
      tspEquivalent?: number;
    };

const UNICODE_FRACTIONS: Record<string, number> = {
  '¼': 0.25,
  '½': 0.5,
  '¾': 0.75,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '⅛': 0.125,
};

const LIQUID_ITEM_RE =
  /\b(?:vinegar|oil|wine|milk|cream|buttermilk|juice|mirin|sake|soy\s+sauce|tamari|fish\s+sauce|relish|extract|stock\b(?!\s*(?:cube|pot|mix|paste|powder)))\b/i;

const SPICE_HERB_RE =
  /\b(?:oregano|basil|thyme|rosemary|dill|parsley|coriander|cumin|paprika|turmeric|masala|curry\s+powder|chilli\s+flakes|chili\s+flakes|chili\s+powder|chilli\s+powder|cayenne|five-?spice|cinnamon|cardamom|fennel|nigella|mustard\s+seeds?|sesame\s+seeds?|pepper|bay\s+leaf|bay\s+leaves|herbs?|saffron|sumac|za'?atar|seasoning|allspice|nutmeg|cloves)\b/i;

const MEAT_CUT_RE = /\b(?:steak|steaks|pork|beef|lamb|duck|venison|chicken\s+thigh|chicken\s+breast|mince)\b/i;

const COUNTED_PRODUCE_OR_BAKERY_RE =
  /\b(?:pepper|peppers|courgette|courgettes|leek|leeks|broccoli|chilli|chillies|plum|plums|nectarine|nectarines|apple|apples|pear|pears|avocado|lime|limes|lemon|lemons|cucumber|aubergine|egg|eggs|bun|buns|roll|rolls|tortilla|tortillas|naan|naans|pitta|pittas|ciabatta|baguette|brioche|fillet|fillets)\b/i;

function roundMetric(value: number): number {
  return Number(value.toFixed(3));
}

export function parseNumberExpr(expr: string): number | null {
  let s = expr.trim();
  if (!s) return null;
  for (const [ch, val] of Object.entries(UNICODE_FRACTIONS)) {
    if (s === ch) return val;
    if (s.endsWith(ch)) {
      const whole = Number(s.slice(0, -ch.length).trim());
      return Number.isFinite(whole) ? whole + val : null;
    }
  }
  const mixed = s.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if (mixed) {
    const den = Number(mixed[3]);
    return den > 0 ? Number(mixed[1]) + Number(mixed[2]) / den : null;
  }
  const frac = s.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (frac) {
    const den = Number(frac[2]);
    return den > 0 ? Number(frac[1]) / den : null;
  }
  const num = Number(s);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function normalizeMetricUnit(rawUnit: string, value: number): { quantity: number; unit: 'G' | 'ML' } | null {
  const u = rawUnit.toLowerCase();
  if (u === 'g' || u === 'gram' || u === 'grams') return { quantity: roundMetric(value), unit: 'G' };
  if (u === 'kg' || u === 'kilogram' || u === 'kilograms') return { quantity: roundMetric(value * 1000), unit: 'G' };
  if (u === 'mg') return { quantity: roundMetric(value / 1000), unit: 'G' };
  if (u === 'ml' || u === 'millilitre' || u === 'millilitres' || u === 'milliliter' || u === 'millilers' || u === 'milliliters') {
    return { quantity: roundMetric(value), unit: 'ML' };
  }
  if (u === 'l' || u === 'ltr' || u === 'litre' || u === 'litres' || u === 'liter' || u === 'liters') {
    return { quantity: roundMetric(value * 1000), unit: 'ML' };
  }
  return null;
}

export function pieceWeightGrams(codeOrName: string): number {
  const s = codeOrName.toLowerCase();
  if (/\bbay[-\s]leaf|\bbay[-\s]leaves/.test(s)) return 1;
  if (/\bgarlic/.test(s)) return 5;
  if (/\bchilli|\bchili|\bscallion|\bspring[-\s]onion|\blemongrass/.test(s)) return 15;
  if (/\bshallot|\blime|\blemon|\bplum/.test(s)) return 50;
  if (/\bchicken[-\s]thigh/.test(s)) return 85;
  if (/\bcarrot|\btomato/.test(s)) return 100;
  if (/\bonion|\blettuce|\bnectarine/.test(s)) return 120;
  if (/\bpotato|\bpepper|\bleek/.test(s)) return 150;
  if (/\bchicken[-\s]breast|\bpork|\bsteak|\bfillet/.test(s)) return 160;
  if (/\bcourgette|\bcucumber|\bciabatta/.test(s)) return 200;
  if (/\bbroccoli|\baubergine/.test(s)) return 300;
  return 50;
}

export function inferDefaultUnitForItem(parsed: Extract<ParsedUnitResult, { kind: 'ok' }>, itemText: string): BaseUnit {
  if (parsed.rawKind === 'exact_metric') return parsed.unit;
  if (LIQUID_ITEM_RE.test(itemText)) return 'ML';
  if (parsed.rawKind === 'piece') {
    if (MEAT_CUT_RE.test(itemText)) return 'G';
    if (COUNTED_PRODUCE_OR_BAKERY_RE.test(itemText)) return 'EACH';
  }
  return parsed.unit;
}

/**
 * Aligns a parsed ingredient measurement to a specific target BaseUnit (G, ML, or EACH),
 * converting spoons, cloves, pods, tins, bags, piece counts, and unnumbered single items.
 */
export function alignMeasurementToUnit(
  parsed: Extract<ParsedUnitResult, { kind: 'ok' }>,
  targetUnit: BaseUnit,
  itemIdentity: string,
): { quantity: number; unit: BaseUnit; note: string | null } {
  const kind = parsed.rawKind ?? 'exact_metric';
  const count = parsed.rawCount ?? parsed.quantity;

  if (kind === 'exact_metric') {
    if (parsed.unit === targetUnit) {
      return { quantity: parsed.quantity, unit: targetUnit, note: parsed.note };
    }
    if (targetUnit === 'EACH') {
      const approxEach = Math.max(1, Math.round(parsed.quantity / pieceWeightGrams(itemIdentity)));
      return { quantity: approxEach, unit: 'EACH', note: parsed.note ?? `${parsed.quantity}${parsed.unit.toLowerCase()}` };
    }
    // G <-> ML density ~1 fallback for honey/sauces/pastes
    return { quantity: parsed.quantity, unit: targetUnit, note: parsed.note };
  }

  if (kind === 'spoon') {
    const tsp = parsed.tspEquivalent ?? count;
    if (targetUnit === 'ML') {
      return { quantity: roundMetric(tsp * 5), unit: 'ML', note: parsed.note };
    }
    if (targetUnit === 'G') {
      const gramsPerTsp = SPICE_HERB_RE.test(itemIdentity) ? 3 : 5;
      return { quantity: roundMetric(tsp * gramsPerTsp), unit: 'G', note: parsed.note };
    }
    return { quantity: 1, unit: 'EACH', note: parsed.note };
  }

  if (kind === 'pinch') {
    if (targetUnit === 'ML') return { quantity: 1, unit: 'ML', note: parsed.note };
    if (targetUnit === 'EACH') return { quantity: 1, unit: 'EACH', note: parsed.note };
    return { quantity: 0.5, unit: 'G', note: parsed.note };
  }

  if (kind === 'clove') {
    if (targetUnit === 'EACH') return { quantity: Math.max(1, Math.ceil(count)), unit: 'EACH', note: parsed.note };
    return { quantity: roundMetric(count * 5), unit: targetUnit, note: parsed.note };
  }

  if (kind === 'pod') {
    if (targetUnit === 'EACH') return { quantity: Math.max(1, Math.ceil(count)), unit: 'EACH', note: parsed.note };
    return { quantity: roundMetric(Math.max(0.5, count * 0.5)), unit: targetUnit, note: parsed.note };
  }

  if (kind === 'tin') {
    if (targetUnit === 'EACH') return { quantity: Math.max(1, Math.ceil(count)), unit: 'EACH', note: parsed.note };
    return { quantity: roundMetric(count * 400), unit: targetUnit, note: parsed.note };
  }

  if (kind === 'cube') {
    if (targetUnit === 'ML') return { quantity: roundMetric(count * 450), unit: 'ML', note: parsed.note };
    if (targetUnit === 'EACH') return { quantity: Math.max(1, Math.ceil(count)), unit: 'EACH', note: parsed.note };
    return { quantity: roundMetric(count * 10), unit: 'G', note: parsed.note };
  }

  if (kind === 'nest') {
    if (targetUnit === 'EACH') return { quantity: Math.max(1, Math.ceil(count)), unit: 'EACH', note: parsed.note };
    return { quantity: roundMetric(count * 65), unit: targetUnit, note: parsed.note };
  }

  if (kind === 'small_pack') {
    if (targetUnit === 'EACH') return { quantity: Math.max(1, Math.ceil(count)), unit: 'EACH', note: parsed.note };
    return { quantity: roundMetric(count * 25), unit: targetUnit, note: parsed.note };
  }

  if (kind === 'herb_bunch') {
    if (targetUnit === 'EACH') return { quantity: Math.max(1, Math.ceil(count)), unit: 'EACH', note: parsed.note };
    const perUnit = /\bbay[-\s]leaf|\bbay[-\s]leaves/i.test(itemIdentity) ? 1 : 20;
    return { quantity: roundMetric(count * perUnit), unit: targetUnit, note: parsed.note };
  }

  if (kind === 'stalk') {
    if (targetUnit === 'EACH') return { quantity: Math.max(1, Math.ceil(count)), unit: 'EACH', note: parsed.note };
    const perUnit = /\bcinnamon/i.test(itemIdentity) ? 5 : 15;
    return { quantity: roundMetric(count * perUnit), unit: targetUnit, note: parsed.note };
  }

  if (kind === 'slice') {
    if (targetUnit === 'EACH') return { quantity: Math.max(1, Math.ceil(count)), unit: 'EACH', note: parsed.note };
    return { quantity: roundMetric(count * 30), unit: targetUnit, note: parsed.note };
  }

  if (kind === 'imperial') {
    if (targetUnit === 'EACH') return { quantity: Math.max(1, Math.ceil(parsed.quantity / 100)), unit: 'EACH', note: parsed.note };
    return { quantity: parsed.quantity, unit: targetUnit, note: parsed.note };
  }

  // kind === 'piece'
  if (targetUnit === 'EACH') {
    const rounded = Math.max(1, Math.ceil(count));
    const fracNote = !Number.isInteger(count) && !parsed.note ? `${count} ${ parsed.itemName }` : parsed.note;
    return { quantity: rounded, unit: 'EACH', note: fracNote };
  }
  if (targetUnit === 'ML') {
    return { quantity: roundMetric(count * 15), unit: 'ML', note: parsed.note ?? `${count} ${parsed.itemName}` };
  }
  const grams = roundMetric(count * pieceWeightGrams(itemIdentity));
  return {
    quantity: grams,
    unit: 'G',
    note: parsed.note ?? `${count} ${parsed.itemName}`,
  };
}

const NUM_TOKEN = String.raw`(?:\d+\s+\d+\s*\/\s*\d+|\d+\s*\/\s*\d+|\d+(?:\.\d+)?|\d*[¼½¾⅓⅔⅛])`;

function cleanExtractedName(raw: string, fallback?: string): string {
  const chosen = (fallback?.trim() || raw).replace(/^\d+\s+/, '').trim();
  return chosen || raw.trim();
}

/**
 * Deterministically parses Gousto ingredient labels, converting metric weights/volumes,
 * spoons (tsp/tbsp), cloves, pods, tins, sachets, piece counts, and unnumbered single items.
 */
export function parseIngredientLabel(
  rawLabel: string,
  cleanFieldName?: string,
  inBox?: number,
): ParsedUnitResult {
  const label = rawLabel.replace(/\u00a0/g, ' ').trim().replace(/\s+/g, ' ');
  if (inBox === 0 || /\bx0$/i.test(label)) {
    return { kind: 'skip' };
  }
  if (!label) {
    return { kind: 'invalid' };
  }
  if (
    /^(?:\d+(?:\.\d+)?\s*(?:ml|l)\s+)?(?:boiling\s+|warm\s+|cold\s+|hot\s+)?water$/i.test(label) ||
    /\b(?:wooden\s+|bamboo\s+)?skewers?\b/i.test(label) ||
    /^(?:to taste\b|drizzle\b)/i.test(label) ||
    /\bto taste$/i.test(label)
  ) {
    return { kind: 'skip' };
  }

  const trailingMultMatch = label.match(/\s+x(\d+)$/i);
  const explicitMult = trailingMultMatch ? Number(trailingMultMatch[1]) : null;
  const withoutMult = trailingMultMatch ? label.slice(0, -trailingMultMatch[0].length).trim() : label;
  const mult = explicitMult ?? (inBox && inBox > 1 ? inBox : 1);

  // 1. Parenthetical metric quantity, e.g. "Finely chopped tomatoes (390g)", "Tomato paste (16g) x2"
  const parenMetric = withoutMult.match(
    /\((?:about\s+|around\s+|approx\.?\s*)?(\d+(?:\.\d+)?)\s*(kg|g|mg|ml|l|ltr|grams?|kilograms?|millilitres?|milliliters?|litres?|liters?)\)/i,
  );
  if (parenMetric) {
    const baseVal = Number(parenMetric[1]);
    const metric = normalizeMetricUnit(parenMetric[2], baseVal * mult);
    if (metric && metric.quantity > 0) {
      const outside = withoutMult.replace(parenMetric[0], '').replace(/\s+/g, ' ').trim();
      const itemName = cleanExtractedName(
        outside.replace(/^[\d¼½¾⅓⅔⅛/.\s]+(?:pots?|tins?|cans?|packs?|sachets?|tbsp|tsp)\s+(?:of\s+)?/i, ''),
        cleanFieldName,
      );
      const note =
        mult > 1
          ? `${mult} x ${parenMetric[1]}${parenMetric[2].toLowerCase()}`
          : outside.toLowerCase() !== itemName.toLowerCase() && outside
            ? outside
            : null;
      return { kind: 'ok', quantity: metric.quantity, unit: metric.unit, itemName, note, rawKind: 'exact_metric' };
    }
  }

  // 2. Leading metric quantity, e.g. "250g British beef mince", "8ml soy sauce"
  const leadingMetric = withoutMult.match(
    /^(\d+(?:\.\d+)?)\s*(kg|g|mg|ml|l|ltr|grams?|kilograms?|millilitres?|milliliters?|litres?|liters?)\b\s*(?:of\s+)?(.+)$/i,
  );
  if (leadingMetric) {
    const metric = normalizeMetricUnit(leadingMetric[2], Number(leadingMetric[1]) * (explicitMult ?? 1));
    if (metric && metric.quantity > 0) {
      const rest = leadingMetric[3].trim();
      const [head, ...prepParts] = rest.split(',');
      const itemName = cleanExtractedName(head.trim(), cleanFieldName);
      const prepNote = prepParts.join(',').trim() || null;
      return { kind: 'ok', quantity: metric.quantity, unit: metric.unit, itemName, note: prepNote, rawKind: 'exact_metric' };
    }
  }

  // 3. Parenthetical non-metric: e.g. "Dried chilli flakes (0.5tsp)", "Garam masala (1tbsp)", "Cucumber (0.5pcs)", "Basa fillets (2pcs)"
  const parenOther = withoutMult.match(
    new RegExp(String.raw`\((${NUM_TOKEN})\s*(tsp|tsps|teaspoons?|tbsp|tbsps|tablespoons?|pcs?|pieces?)\)`, 'i'),
  );
  if (parenOther) {
    const val = parseNumberExpr(parenOther[1]);
    if (val !== null) {
      const total = roundMetric(val * mult);
      const u = parenOther[2].toLowerCase();
      const outside = withoutMult.replace(parenOther[0], '').replace(/\s+/g, ' ').trim();
      const itemName = cleanExtractedName(outside, cleanFieldName);
      if (u.startsWith('pc') || u.startsWith('piece')) {
        const rounded = Math.max(1, Math.ceil(total));
        const note = !Number.isInteger(total) ? `${total} ${itemName}` : null;
        return { kind: 'ok', quantity: rounded, unit: 'EACH', itemName, note, rawKind: 'piece', rawCount: total };
      }
      const isTbsp = u.startsWith('tb');
      const tspEq = total * (isTbsp ? 3 : 1);
      const note = `${total} ${isTbsp ? 'tbsp' : 'tsp'}`;
      const defaultUnit: BaseUnit = LIQUID_ITEM_RE.test(itemName) ? 'ML' : 'G';
      const defaultQty = defaultUnit === 'ML' ? roundMetric(tspEq * 5) : roundMetric(tspEq * (SPICE_HERB_RE.test(itemName) ? 3 : 5));
      return {
        kind: 'ok',
        quantity: defaultQty,
        unit: defaultUnit,
        itemName,
        note,
        rawKind: 'spoon',
        rawCount: total,
        tspEquivalent: tspEq,
      };
    }
  }

  // 4. Leading unit phrase: e.g. "1/2 tsp dried chilli flakes", "2 tbsp sesame oil", "1 tin of chopped tomatoes", "2 garlic cloves", "1 bag of roasted peanuts"
  const leadingUnit = withoutMult.match(
    new RegExp(
      String.raw`^(${NUM_TOKEN})\s*(tsp|tsps|teaspoons?|tbsp|tbsps|tablespoons?|pinch(?:es)?|dash(?:es)?|tins?|cans?|bags?|sachets?|packets?|pkts?|pots?|tubs?|jars?|bottles?|nests?|cubes?|cloves?|pods?|bunch(?:es)?|handfuls?|sprigs?|slices?|sheets?|rashers?|stems?|stalks?|sticks?|thumbs?|cups?|oz|ounces?|fl\.?\s*oz|lbs?|pounds?|pints?)\b\s*(?:of\s+)?(.+)$`,
      'i',
    ),
  );
  if (leadingUnit) {
    const val = parseNumberExpr(leadingUnit[1]);
    if (val !== null) {
      const total = roundMetric(val * (explicitMult ?? 1));
      const u = leadingUnit[2].toLowerCase();
      const [head, ...prepParts] = leadingUnit[3].split(',');
      const itemName = cleanExtractedName(head.trim(), cleanFieldName);
      const unitNote = `${leadingUnit[1].trim()} ${u}${explicitMult ? ` x${explicitMult}` : ''}`;
      const extraPrep = prepParts.join(',').trim();
      const note = extraPrep ? `${unitNote}, ${extraPrep}` : unitNote;

      if (u.startsWith('tsp') || u.startsWith('teaspoon') || u.startsWith('tbsp') || u.startsWith('tablespoon')) {
        const isTbsp = u.startsWith('tb') || u.startsWith('table');
        const tspEq = total * (isTbsp ? 3 : 1);
        const defaultUnit: BaseUnit = LIQUID_ITEM_RE.test(itemName) ? 'ML' : 'G';
        const defaultQty =
          defaultUnit === 'ML' ? roundMetric(tspEq * 5) : roundMetric(tspEq * (SPICE_HERB_RE.test(itemName) ? 3 : 5));
        return { kind: 'ok', quantity: defaultQty, unit: defaultUnit, itemName, note, rawKind: 'spoon', rawCount: total, tspEquivalent: tspEq };
      }
      if (u.startsWith('pinch') || u.startsWith('dash')) {
        return { kind: 'ok', quantity: 0.5, unit: 'G', itemName, note, rawKind: 'pinch', rawCount: total };
      }
      if (u.startsWith('tin') || u.startsWith('can')) {
        const defaultUnit: BaseUnit = LIQUID_ITEM_RE.test(itemName) ? 'ML' : 'G';
        return { kind: 'ok', quantity: roundMetric(total * 400), unit: defaultUnit, itemName, note, rawKind: 'tin', rawCount: total };
      }
      if (u.startsWith('cube')) {
        return { kind: 'ok', quantity: roundMetric(total * 10), unit: 'G', itemName, note, rawKind: 'cube', rawCount: total };
      }
      if (u.startsWith('nest')) {
        return { kind: 'ok', quantity: roundMetric(total * 65), unit: 'G', itemName, note, rawKind: 'nest', rawCount: total };
      }
      if (/^(?:bag|sachet|packet|pkt|pot|tub|jar|bottle)/.test(u)) {
        const defaultUnit: BaseUnit = LIQUID_ITEM_RE.test(itemName) ? 'ML' : 'G';
        return { kind: 'ok', quantity: roundMetric(total * 25), unit: defaultUnit, itemName, note, rawKind: 'small_pack', rawCount: total };
      }
      if (/^(?:bunch|handful|sprig)/.test(u)) {
        return { kind: 'ok', quantity: roundMetric(total * 20), unit: 'G', itemName, note, rawKind: 'herb_bunch', rawCount: total };
      }
      if (/^(?:stem|stalk|stick|thumb)/.test(u)) {
        return { kind: 'ok', quantity: roundMetric(total * 15), unit: 'G', itemName, note, rawKind: 'stalk', rawCount: total };
      }
      if (/^(?:slice|sheet|rasher)/.test(u)) {
        return { kind: 'ok', quantity: roundMetric(total * 30), unit: 'G', itemName, note, rawKind: 'slice', rawCount: total };
      }
      if (/^(?:cup|oz|ounce|fl|lb|pound|pint)/.test(u)) {
        const isLiquid = /^fl|^pint/i.test(u) || (u.startsWith('cup') && LIQUID_ITEM_RE.test(itemName));
        const factor = u.startsWith('cup') ? (isLiquid ? 240 : 200) : u.startsWith('pint') ? 568 : u.startsWith('lb') || u.startsWith('pound') ? 454 : /^fl/i.test(u) ? 30 : 28;
        return {
          kind: 'ok',
          quantity: roundMetric(total * factor),
          unit: isLiquid ? 'ML' : 'G',
          itemName,
          note,
          rawKind: 'imperial',
          rawCount: total,
        };
      }
    }
  }

  // 5. Trailing unit words without "of": e.g. "2 garlic cloves", "Garlic clove x2", "1 chicken stock cube", "Cardamom pod x6", "1 dried bay leaf", "1 lemongrass stem", "6 lasagne sheets", "2 wheat noodle nests"
  const leadingNumberItem = withoutMult.match(new RegExp(String.raw`^(?:(${NUM_TOKEN})\s+)?(.+)$`, 'i'));
  if (leadingNumberItem) {
    const leadingVal = leadingNumberItem[1] ? parseNumberExpr(leadingNumberItem[1]) : null;
    if (leadingNumberItem[1] && leadingVal === null) return { kind: 'invalid' };
    const restText = leadingNumberItem[2].trim();
    const [head, ...prepParts] = restText.split(',');
    const headClean = head.trim();
    const prepNote = prepParts.join(',').trim();
    const count = roundMetric((leadingVal ?? 1) * (leadingVal !== null ? (explicitMult ?? 1) : mult));
    const itemName = cleanExtractedName(headClean, cleanFieldName);
    const rawPhrase = `${count} ${headClean}`;

    if (/\bgarlic\s+cloves?\b/i.test(headClean)) {
      return { kind: 'ok', quantity: roundMetric(count * 5), unit: 'G', itemName, note: rawPhrase, rawKind: 'clove', rawCount: count };
    }
    if (/\bcardamom\s+pods?\b/i.test(headClean)) {
      return { kind: 'ok', quantity: roundMetric(Math.max(0.5, count * 0.5)), unit: 'G', itemName, note: rawPhrase, rawKind: 'pod', rawCount: count };
    }
    if (/\bstock\s+(?:cubes?|pots?)\b/i.test(headClean)) {
      return { kind: 'ok', quantity: roundMetric(count * 10), unit: 'G', itemName, note: rawPhrase, rawKind: 'cube', rawCount: count };
    }
    if (/\bnoodle\s+nests?\b/i.test(headClean)) {
      return { kind: 'ok', quantity: roundMetric(count * 65), unit: 'G', itemName, note: rawPhrase, rawKind: 'nest', rawCount: count };
    }
    if (/\bbay\s+(?:leaf|leaves)\b/i.test(headClean)) {
      return { kind: 'ok', quantity: roundMetric(Math.max(1, count)), unit: 'G', itemName, note: rawPhrase, rawKind: 'herb_bunch', rawCount: count };
    }
    if (/\b(?:lemongrass\s+(?:stems?|stalks?)|celery\s+sticks?|cinnamon\s+sticks?)\b/i.test(headClean)) {
      const per = /cinnamon/i.test(headClean) ? 5 : 15;
      return { kind: 'ok', quantity: roundMetric(count * per), unit: 'G', itemName, note: rawPhrase, rawKind: 'stalk', rawCount: count };
    }
    if (/\b(?:sheets?|slices?|rashers?)\b/i.test(headClean)) {
      return { kind: 'ok', quantity: roundMetric(count * 30), unit: 'G', itemName, note: rawPhrase, rawKind: 'slice', rawCount: count };
    }

    // 6. Piece count ("2 brioche buns", "1/2 cucumber", "Tomato x2") or unnumbered single item ("Red onion", "Lime", "Gem lettuce")
    if (/^[a-zA-Z]/.test(headClean)) {
      const roundedEach = Math.max(1, Math.ceil(count));
      const note = !Number.isInteger(count) ? `${leadingNumberItem[1]?.trim() ?? count} ${headClean}` : prepNote || null;
      return {
        kind: 'ok',
        quantity: roundedEach,
        unit: 'EACH',
        itemName,
        note,
        rawKind: 'piece',
        rawCount: count,
      };
    }
  }

  return { kind: 'invalid' };
}
