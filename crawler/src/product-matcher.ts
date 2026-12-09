import { readFileSync } from 'node:fs';
import {
  CatalogProductSchema,
  isValidRetailerProductUrl,
  type BaseUnit,
  type CatalogIngredient,
  type CatalogProduct,
  type RetailerCode,
} from './schema.js';

export interface ProductQueryRule {
  searchTerms: string[];
  requiredAny: string[][];
  exclude?: string[];
}

export interface RawRetailerCandidate {
  retailerCode: RetailerCode;
  title: string;
  productUrl: string;
}

const GLOBAL_DISQUALIFIERS = [
  'flavour',
  'flavored',
  'flavoured',
  'crisps',
  'chips',
  'cracker',
  'biscuit',
  'cookie',
  'cake',
  'chocolate',
  'candy',
  'gummy',
  'gummies',
  'capsule',
  'tablet',
  'beverage',
  'drink',
  'soda',
  'juice',
  'wine',
  'beer',
  'abv',
  'whipping',
  'yogurt',
  'yoghurt',
  'nugget',
  'kiev',
  'burger',
  'pizza',
  'lasagne',
  'cheesecake',
  'crunch',
  'flaxseed',
  'fishcake',
  'goujon',
  'pickled',
  'preserved',
  'fermented',
  'marinated',
  'seasoned',
  'salted',
  'curried',
  'charcoal',
  'microwave',
  'sichuan',
  'peppercorn',
  'instant',
  'congee',
  'kit',
  'plate',
  'bowl',
  'tray',
  'chopstick',
  'shampoo',
  'soap',
  'lotion',
];

const UNSOLICITED_MODIFIERS = [
  'sauce',
  'sriracha',
  'ketchup',
  'mayonnaise',
  'paste',
  'soup',
  'broth',
  'seasoning',
  'vermicelli',
  'noodle',
  'kimchi',
  'wasabi',
  'colouring',
  'coloring',
  'snack',
  'baked',
  'garlic',
  'chilli',
  'chili',
  'honey',
  'strawberry',
  'truffle',
];

const GENERIC_MODIFIERS = new Set([
  'fresh',
  'raw',
  'dry',
  'dried',
  'plain',
  'solid',
  'whole',
  'fine',
  'intense',
  'cornish',
  'skinless',
  'boneless',
  'white',
  'chopped',
  'in',
  'and',
]);

export function stemToken(word: string): string {
  const w = word.toLowerCase();
  if (w.length <= 3) return w;
  if (w.endsWith('oes') && w.length > 4) return w.slice(0, -2); // tomatoes -> tomato, potatoes -> potato
  if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y'; // berries -> berry
  if (w.endsWith('ves') && w.length > 4) return w.slice(0, -3) + 'f'; // leaves -> leaf
  if (w.endsWith('ches') || w.endsWith('shes') || w.endsWith('sses') || w.endsWith('xes')) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us')) return w.slice(0, -1);
  return w;
}

export function tokenizeAscii(text: string): Set<string> {
  const ascii = text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^\x20-\x7E]+/g, ' ')
    .toLowerCase();
  const rawWords = ascii.split(/[^a-z0-9]+/).filter(Boolean);
  const tokens = new Set<string>();
  for (const w of rawWords) {
    tokens.add(w);
    tokens.add(stemToken(w));
  }
  return tokens;
}

export function loadProductQueryRules(path: string): Map<string, ProductQueryRule> {
  const raw = JSON.parse(readFileSync(path, 'utf8')) as { queries: Record<string, ProductQueryRule> };
  return new Map(Object.entries(raw.queries));
}

export function buildDefaultQueryRule(ingredient: CatalogIngredient): ProductQueryRule {
  const coreWords = ingredient.name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !GENERIC_MODIFIERS.has(w))
    .map(stemToken);
  const terms = [ingredient.name];
  if (ingredient.form && !ingredient.name.toLowerCase().includes(ingredient.form.toLowerCase())) {
    terms.unshift(`${ingredient.form} ${ingredient.name}`);
  }
  return {
    searchTerms: terms,
    requiredAny: [coreWords.length > 0 ? coreWords : [stemToken(ingredient.name)]],
    exclude: [],
  };
}

export function parseProductPack(
  rawTitle: string,
  expectedUnit: BaseUnit,
): { packQuantity: number | null; packUnit: BaseUnit | null; packLabel: string } | null {
  const ascii = rawTitle.replace(/[^\x20-\x7E]+/g, ' ').replace(/\s+/g, ' ').trim();

  // If the ingredient is counted in EACH, check explicit item/fillet/pack counts BEFORE metric weights
  // so titles like "Tesco 2 Boneless Basa Fillets 250G" resolve to 2 EACH instead of failing on 250G.
  if (expectedUnit === 'EACH') {
    // Liquid volumes (ml/l) are never counted EACH produce/bakery items
    if (/(?<![0-9.])(\d+(?:\.\d+)?)\s*(ml|l|ltr|litres?|liters?)\b/i.test(ascii)) {
      return null;
    }
    const eachCountMatch =
      ascii.match(/\bbox\s+of\s+(\d+)\b/i) ??
      ascii.match(/(?<![0-9.])(\d+)\s*(?:pack|pk|pcs?|pieces?)\b/i) ??
      ascii.match(/(?<![0-9.])(\d+)\s+(?:boneless\s+|skinless\s+|fresh\s+|frozen\s+)*[a-z]+\s+fillets?\b/i);
    if (eachCountMatch) {
      const count = Number(eachCountMatch[1]);
      if (Number.isInteger(count) && count > 0) {
        const packLabel = /box\s+of/i.test(eachCountMatch[0])
          ? `Box of ${count}`
          : count === 1
            ? '1 each'
            : `${count} pack`;
        return { packQuantity: count, packUnit: 'EACH', packLabel };
      }
    }
    if (/\bloose\b/i.test(ascii)) {
      return { packQuantity: null, packUnit: null, packLabel: 'Loose, sold by weight' };
    }
    // If sold by weight without a piece count (e.g. "Basa Fillets 250g"), treat as uncounted pack requiring check
    if (/(?<![0-9.])(\d+(?:\.\d+)?)\s*(kg|g)\b/i.test(ascii)) {
      const w = ascii.match(/(?<![0-9.])(\d+(?:\.\d+)?)\s*(kg|g)\b/i)!;
      return { packQuantity: null, packUnit: null, packLabel: `${w[1]} ${w[2].toLowerCase()} pack (check piece count)` };
    }
    return { packQuantity: 1, packUnit: 'EACH', packLabel: '1 each' };
  }

  // 1. Multi-pack mass or volume: e.g. "4 x 400g", "6x330ml"
  const multiMetric = ascii.match(/(?<![a-z0-9.])(\d+)\s*[xX]\s*(\d+(?:\.\d+)?)\s*(kg|g|ml|l|ltr|litres?|liters?)\b/i);
  if (multiMetric) {
    const count = Number(multiMetric[1]);
    const amount = Number(multiMetric[2]);
    const rawU = multiMetric[3].toLowerCase();
    const isMass = rawU === 'g' || rawU === 'kg';
    const unit: BaseUnit = isMass ? 'G' : 'ML';
    if (unit !== expectedUnit) return null;
    const factor = rawU === 'kg' || rawU.startsWith('l') ? 1000 : 1;
    const total = Number((count * amount * factor).toFixed(3));
    if (total <= 0) return null;
    return {
      packQuantity: total,
      packUnit: unit,
      packLabel: `${count} x ${multiMetric[2]} ${rawU === 'ltr' ? 'l' : rawU}`,
    };
  }

  // 2. Single mass or volume: e.g. "200g", "1.5Kg", "250Ml", "Milk1ltr", "1 Litre"
  const singleMetric = ascii.match(/(?<![0-9.])(\d+(?:\.\d+)?)\s*(kg|g|ml|l|ltr|litres?|liters?)\b/i);
  if (singleMetric) {
    const amount = Number(singleMetric[1]);
    const rawU = singleMetric[2].toLowerCase();
    const isMass = rawU === 'g' || rawU === 'kg';
    const unit: BaseUnit = isMass ? 'G' : 'ML';
    if (unit !== expectedUnit) return null;
    const factor = rawU === 'kg' || rawU.startsWith('l') ? 1000 : 1;
    const total = Number((amount * factor).toFixed(3));
    if (total <= 0) return null;
    let packLabel: string;
    if (unit === 'G') {
      packLabel = total >= 1000 && total % 1000 === 0 ? `${total / 1000} kg` : `${total} g`;
    } else {
      packLabel =
        total >= 1000 && total % 1000 === 0
          ? `${total / 1000} ${total === 1000 ? 'litre' : 'litres'}`
          : `${total} ml`;
    }
    return { packQuantity: total, packUnit: unit, packLabel };
  }

  // 3. Unweighed multi-pack for a G/ML ingredient (like "Garlic 4 Pack") -> manual pack check
  const countMatch =
    ascii.match(/\bbox\s+of\s+(\d+)\b/i) ??
    ascii.match(/(?<![0-9.])(\d+)\s*(?:pack|pk|pcs?|pieces?)\b/i);
  if (countMatch) {
    const count = Number(countMatch[1]);
    if (!Number.isInteger(count) || count <= 0) return null;
    return { packQuantity: null, packUnit: null, packLabel: `${count} pack (sold without fixed weight)` };
  }

  // 4. Loose item sold by weight
  if (/\bloose\b/i.test(ascii)) {
    return { packQuantity: null, packUnit: null, packLabel: 'Loose, sold by weight' };
  }

  return null;
}

export function matchRetailerProduct(
  ingredient: CatalogIngredient,
  rule: ProductQueryRule,
  candidate: RawRetailerCandidate,
  verifiedOn: string,
): CatalogProduct | null {
  const cleanName = candidate.title.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleanName || cleanName.length > 200) return null;
  if (!isValidRetailerProductUrl(candidate.retailerCode, candidate.productUrl)) return null;

  const titleTokens = tokenizeAscii(cleanName);
  const ingTokens = tokenizeAscii(`${ingredient.name} ${ingredient.form ?? ''}`);

  // Must satisfy at least one required token group
  const matchesRequired = rule.requiredAny.some((group) =>
    group.every((token) => titleTokens.has(token.toLowerCase()) || titleTokens.has(stemToken(token))),
  );
  if (!matchesRequired) return null;

  // Reject global compound-product disqualifiers unless part of the ingredient's own name
  for (const bad of [...GLOBAL_DISQUALIFIERS, ...UNSOLICITED_MODIFIERS]) {
    const stemmed = stemToken(bad);
    if ((titleTokens.has(bad) || titleTokens.has(stemmed)) && !ingTokens.has(bad) && !ingTokens.has(stemmed)) {
      return null;
    }
  }
  if (titleTokens.has('powder') && !ingTokens.has('powder') && !ingTokens.has('ground') && !ingTokens.has('mix') && !ingTokens.has('flour') && !ingTokens.has('starch')) {
    return null;
  }

  // Reject ingredient-specific exclusions
  for (const bad of rule.exclude ?? []) {
    const stemmed = stemToken(bad);
    if (titleTokens.has(bad.toLowerCase()) || titleTokens.has(stemmed)) {
      return null;
    }
  }

  const pack = parseProductPack(cleanName, ingredient.unit);
  if (!pack) return null;
  // Reject wholesale/catering sacks (> 5 kg or > 5 L)
  if (pack.packQuantity !== null && pack.packQuantity > 5000) return null;

  return CatalogProductSchema.parse({
    ingredientCode: ingredient.code,
    retailerCode: candidate.retailerCode,
    name: cleanName,
    productUrl: candidate.productUrl,
    packQuantity: pack.packQuantity,
    packUnit: pack.packUnit,
    packLabel: pack.packLabel,
    verifiedOn,
  });
}
