import { readFileSync } from 'node:fs';
import {
  CatalogIngredientSchema,
  UnifiedRecipeSchema,
  type BaseUnit,
  type CatalogIngredient,
  type Cuisine,
  type MealType,
  type RecipeIngredient,
  type UnifiedRecipe,
  type UnmappedIngredientCandidate,
} from './schema.js';
import { alignMeasurementToUnit, inferDefaultUnitForItem, parseIngredientLabel } from './units.js';

const GOUSTO_COOKBOOK_PREFIX = 'https://www.gousto.co.uk/cookbook/';

const CUISINE_MAP: Record<string, { cuisine: Cuisine; prefix: string }> = {
  american: { cuisine: 'american', prefix: 'us' },
  chinese: { cuisine: 'chinese', prefix: 'cn' },
  french: { cuisine: 'french', prefix: 'fr' },
  german: { cuisine: 'german', prefix: 'de' },
  greek: { cuisine: 'greek', prefix: 'gr' },
  indian: { cuisine: 'indian', prefix: 'in' },
  irish: { cuisine: 'irish', prefix: 'ie' },
  italian: { cuisine: 'italian', prefix: 'it' },
  japanese: { cuisine: 'japanese', prefix: 'jp' },
  korean: { cuisine: 'korean', prefix: 'kr' },
  spanish: { cuisine: 'spanish', prefix: 'es' },
  thai: { cuisine: 'thai', prefix: 'th' },
  vietnamese: { cuisine: 'vietnamese', prefix: 'vn' },
};

const ORIGIN_PREFIXES =
  /^(?:british|irish|italian|scottish|welsh|greek|spanish|thai|indian|chinese|japanese|korean|vietnamese|free[- ]range|organic)\s+/i;

const NON_VEGETARIAN_TOKENS =
  /\b(?:chicken|beef|pork|bacon|pancetta|chorizo|ham|lamb|duck|turkey|sausage|mince|steak|gammon|salami|nduja|prosciutto|pepperoni|venison|salmon|cod|haddock|pollock|prawns?|shrimp|fish|anchov(?:y|ies)|tuna|crab|clam|mussel|squid|worcester(?:shire)?|hendersons?|gelatine)\b/i;

const NON_VEGAN_TOKENS =
  /\b(?:milk|cream|creme fraiche|crème fraîche|cheese|cheddar|mozzarella|parmesan|pecorino|feta|halloumi|paneer|ricotta|mascarpone|gouda|brie|butter|ghee|yoghurt|yogurt|buttermilk|eggs?|mayonnaise|aioli|honey|brioche)\b/i;

interface GoustoIngredient {
  gousto_uuid?: string;
  label?: string;
  name?: string;
  allergens?: { allergen?: { slug?: string }[] };
}

interface GoustoEntry {
  title?: string;
  description?: string;
  prep_times?: { for_2?: number; for_4?: number };
  cuisine?: { slug?: string };
  categories?: { title?: string; url?: string }[];
  ingredients?: GoustoIngredient[];
  cooking_instructions?: { order?: number; instruction?: string }[];
  portion_sizes?: {
    portions?: number;
    is_offered?: boolean;
    ingredients_skus?: { id?: string; quantities?: { in_box?: number } }[];
  }[];
  seo?: { canonical?: string; open_graph_image?: string; description?: string };
  media?: { images?: { image?: string; width?: number }[] };
}

export function loadCatalogIngredients(path: string): Map<string, CatalogIngredient> {
  const raw = JSON.parse(readFileSync(path, 'utf8')) as { ingredients: unknown[] };
  const map = new Map<string, CatalogIngredient>();
  for (const item of raw.ingredients) {
    const parsed = CatalogIngredientSchema.parse(item);
    map.set(parsed.code, parsed);
  }
  return map;
}

export function loadAliases(path: string): Map<string, string> {
  const raw = JSON.parse(readFileSync(path, 'utf8')) as { aliases: Record<string, string> };
  const map = new Map<string, string>();
  for (const [k, v] of Object.entries(raw.aliases)) {
    map.set(normalizeLookupKey(k), v);
  }
  return map;
}

export function normalizeLookupKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/^\d+(?:\.\d+)?\s*(?:kg|g|ml|l)?\b\s*/i, '')
    .replace(ORIGIN_PREFIXES, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function htmlToPlainInstruction(html: string): string {
  return html
    .replace(/<span[^>]*>\s*\[s\]\s*<\/span>/gi, '(s)')
    .replace(/\[s\]/gi, '(s)')
    .replace(/<span[^>]*>\s*\[[^\]]+\]\s*<\/span>/gi, '')
    .replace(/\s*\[[^\]]*\d[^\]]*\]/g, '')
    .split(/<\/(?:p|li|div)>|<br\s*\/?>/gi)
    .map((part) =>
      part
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&deg;/gi, '°')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter(Boolean)
    .map((sentence) => (/[.!?]$/.test(sentence) ? sentence : `${sentence}.`))
    .join(' ');
}

export function deriveUnmappedIdentity(
  rawName: string,
  unit: BaseUnit,
  allergens: string[],
  recipeIsVeg: boolean,
  recipeIsVegan: boolean,
): CatalogIngredient {
  const cleaned = rawName
    .replace(/\([^)]*\)/g, ' ')
    .replace(/^\d+(?:\.\d+)?\s*(?:kg|g|ml|l)?\b\s*/i, '')
    .replace(ORIGIN_PREFIXES, '')
    .replace(/\s+/g, ' ')
    .trim();

  let form: string | null = null;
  let base = cleaned;
  const formPatterns: [RegExp, string][] = [
    [/\bfresh\s+/i, 'fresh'],
    [/\bdried\s+/i, 'dried'],
    [/\btinned\s+|\bcanned\s+/i, 'canned'],
    [/\bfrozen\s+/i, 'frozen'],
    [/\bground\s+/i, 'ground'],
    [/\bsmoked\s+/i, 'smoked'],
    [/\broasted\s+/i, 'roasted'],
  ];
  for (const [pattern, detected] of formPatterns) {
    if (pattern.test(base)) {
      form = detected;
      base = base.replace(pattern, '').trim();
      break;
    }
  }

  const slugBase = base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const code = (form ? `${slugBase}-${form}` : slugBase).slice(0, 100);
  const displayName = (base.charAt(0).toUpperCase() + base.slice(1)).slice(0, 120);

  const explicitVegan = /\b(?:vegan|plant[- ]based)\b/i.test(rawName);
  const explicitMeatFree = explicitVegan || /\b(?:vegetarian|meat[- ]free|meatless)\b/i.test(rawName);
  const explicitDairyEggFree =
    explicitVegan || (/\bdairy[- ]free\b/i.test(rawName) && !/\beggs?\b/i.test(rawName));

  const hasAnimalFlesh =
    !explicitMeatFree &&
    (NON_VEGETARIAN_TOKENS.test(rawName) || allergens.some((a) => ['fish', 'crustaceans', 'molluscs'].includes(a)));
  const hasDairyOrEgg =
    !explicitDairyEggFree &&
    (NON_VEGAN_TOKENS.test(rawName) || allergens.some((a) => ['milk', 'egg', 'eggs'].includes(a)));

  const vegetarian = recipeIsVeg || !hasAnimalFlesh;
  const vegan = vegetarian && (recipeIsVegan || !hasDairyOrEgg);

  return CatalogIngredientSchema.parse({ code, name: displayName, form, unit, vegetarian, vegan });
}

function resolveFinishedDishImage(entry: GoustoEntry): string | null {
  const og = entry.seo?.open_graph_image?.trim();
  if (og && og.startsWith('https://')) return og;
  const images = (entry.media?.images ?? []).filter((i) => i.image?.startsWith('https://'));
  if (images.length === 0) return null;
  images.sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
  return images[0].image ?? null;
}

function inferMealTypes(entry: GoustoEntry): MealType[] {
  const cats = (entry.categories ?? []).map((c) => `${c.title ?? ''} ${c.url ?? ''}`.toLowerCase()).join(' ');
  return /\bbreakfast|brunch\b/.test(cats) ? ['breakfast'] : ['lunch', 'dinner'];
}

function accumulateIngredient(map: Map<string, RecipeIngredient>, code: string, quantity: number, unit: BaseUnit, note: string | null): void {
  const existing = map.get(code);
  if (existing) {
    const sum = existing.quantity + quantity;
    existing.quantity = unit === 'EACH' ? Math.max(1, Math.round(sum)) : Number(sum.toFixed(3));
    if (note && (!existing.note || !existing.note.includes(note))) {
      existing.note = existing.note ? `${existing.note}; ${note}` : note;
    }
  } else {
    map.set(code, { code, quantity: unit === 'EACH' ? Math.max(1, Math.round(quantity)) : quantity, unit, note });
  }
}

export interface NormalizationResult {
  recipes: UnifiedRecipe[];
  unmappedIngredients: UnmappedIngredientCandidate[];
  skipped: number;
}

export function normalizeGoustoBatch(
  entries: { slug: string; raw: unknown }[],
  catalog: Map<string, CatalogIngredient>,
  aliases: Map<string, string>,
): NormalizationResult {
  const recipes: UnifiedRecipe[] = [];
  const unmappedMap = new Map<string, UnmappedIngredientCandidate>();
  const seenRecipeCodes = new Set<string>();
  let skipped = 0;

  for (const { slug, raw } of entries) {
    const envelope = raw as { data?: { entry?: GoustoEntry }; entry?: GoustoEntry };
    const entry = envelope?.data?.entry ?? envelope?.entry ?? (raw as GoustoEntry);
    const sourceUrl = entry?.seo?.canonical?.trim() || `${GOUSTO_COOKBOOK_PREFIX}recipes/${slug}`;
    if (!sourceUrl.startsWith(GOUSTO_COOKBOOK_PREFIX) || !entry?.ingredients?.length) {
      skipped++;
      continue;
    }

    const cuisineSlug = entry.cuisine?.slug?.toLowerCase().trim() ?? '';
    const categoryUrls = (entry.categories ?? []).map((c) => c.url?.toLowerCase() ?? '');
    const categoryCuisine = ['asian', 'fusion', 'mediterranean', 'european', ''].includes(cuisineSlug)
      ? Object.keys(CUISINE_MAP).find((key) => categoryUrls.includes(`/${key}-recipes`))
      : undefined;
    const mappedCuisine =
      CUISINE_MAP[cuisineSlug] ??
      (categoryCuisine ? CUISINE_MAP[categoryCuisine] : undefined) ??
      (cuisineSlug === 'british' && /\birish|colcannon|boxty|coddle|guinness\b/i.test(`${entry.title} ${entry.description}`)
        ? CUISINE_MAP.irish
        : undefined);
    if (!mappedCuisine) {
      skipped++;
      continue;
    }

    const portionSpec =
      (entry.portion_sizes ?? []).find((p) => p.portions === 2 && p.is_offered !== false) ??
      (entry.portion_sizes ?? []).find((p) => p.portions && p.portions >= 1 && p.portions <= 8);
    const servings = portionSpec?.portions ?? 2;
    const cookingTimeMinutes =
      servings === 4 ? (entry.prep_times?.for_4 ?? entry.prep_times?.for_2 ?? 0) : (entry.prep_times?.for_2 ?? entry.prep_times?.for_4 ?? 0);

    if (!Number.isInteger(servings) || servings < 1 || servings > 8 || !Number.isInteger(cookingTimeMinutes) || cookingTimeMinutes < 1 || cookingTimeMinutes > 720) {
      skipped++;
      continue;
    }

    const skuQuantities = portionSpec?.ingredients_skus
      ? new Map(portionSpec.ingredients_skus.map((s) => [s.id ?? '', s.quantities?.in_box ?? 0]))
      : null;

    const catText = (entry.categories ?? []).map((c) => `${c.title ?? ''} ${c.url ?? ''}`.toLowerCase()).join(' ');
    const recipeIsVegan = /\bvegan\b/.test(catText);
    const recipeIsVeg = recipeIsVegan || /\bvegetarian|plant-based|meat-free\b/.test(catText);

    const code = `${mappedCuisine.prefix}-${slug.replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '')}`;
    if (seenRecipeCodes.has(code)) continue;

    const combinedIngredients = new Map<string, RecipeIngredient>();
    const pendingUnmapped: { candidate: CatalogIngredient; rawLabel: string }[] = [];
    let valid = true;

    for (const ing of entry.ingredients) {
      const inBox = skuQuantities && ing.gousto_uuid ? (skuQuantities.get(ing.gousto_uuid) ?? 0) : undefined;
      if (skuQuantities && (inBox === undefined || inBox <= 0)) continue;

      const parsed = parseIngredientLabel(ing.label ?? '', ing.name, inBox);
      if (parsed.kind === 'skip') continue;
      if (parsed.kind === 'invalid') {
        valid = false;
        break;
      }

      const lookupKey = normalizeLookupKey(ing.name || parsed.itemName);
      const aliasCode = aliases.get(lookupKey) ?? (catalog.has(lookupKey.replace(/\s+/g, '-')) ? lookupKey.replace(/\s+/g, '-') : undefined);

      if (aliasCode && catalog.has(aliasCode)) {
        const canonical = catalog.get(aliasCode)!;
        const aligned = alignMeasurementToUnit(parsed, canonical.unit, `${canonical.code} ${canonical.name}`);
        accumulateIngredient(combinedIngredients, canonical.code, aligned.quantity, aligned.unit, aligned.note);
      } else {
        const allergenSlugs = (ing.allergens?.allergen ?? []).map((a) => a.slug?.toLowerCase() ?? '').filter(Boolean);
        const rawItemText = aliasCode ? aliasCode.replace(/-/g, ' ') : (ing.name || parsed.itemName);
        const defaultUnit = inferDefaultUnitForItem(parsed, rawItemText);
        const derived = deriveUnmappedIdentity(rawItemText, defaultUnit, allergenSlugs, recipeIsVeg, recipeIsVegan);
        if (!derived.code) {
          valid = false;
          break;
        }
        if (catalog.has(derived.code)) {
          const canonical = catalog.get(derived.code)!;
          const aligned = alignMeasurementToUnit(parsed, canonical.unit, `${canonical.code} ${canonical.name}`);
          accumulateIngredient(combinedIngredients, canonical.code, aligned.quantity, aligned.unit, aligned.note);
        } else {
          const prev = unmappedMap.get(derived.code) ?? pendingUnmapped.find((p) => p.candidate.code === derived.code)?.candidate;
          const targetCandidate = prev ?? derived;
          const aligned = alignMeasurementToUnit(parsed, targetCandidate.unit, `${targetCandidate.code} ${targetCandidate.name}`);
          pendingUnmapped.push({ candidate: targetCandidate, rawLabel: ing.label ?? parsed.itemName });
          accumulateIngredient(combinedIngredients, targetCandidate.code, aligned.quantity, aligned.unit, aligned.note);
        }
      }
    }

    if (!valid || combinedIngredients.size === 0) {
      skipped++;
      continue;
    }

    const rawSteps = [...(entry.cooking_instructions ?? [])]
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map((s) => htmlToPlainInstruction(s.instruction ?? ''))
      .filter(Boolean);

    if (rawSteps.length === 0) {
      skipped++;
      continue;
    }

    const recipe = UnifiedRecipeSchema.parse({
      code,
      name: (entry.title ?? slug).trim(),
      nativeName: null,
      description: htmlToPlainInstruction(entry.description || entry.seo?.description || entry.title || '').slice(0, 1000),
      cuisine: mappedCuisine.cuisine,
      mealTypes: inferMealTypes(entry),
      servings,
      cookingTimeMinutes,
      sourceAuthor: 'Gousto',
      sourceUrl,
      imageUrl: resolveFinishedDishImage(entry),
      ingredients: [...combinedIngredients.values()],
      steps: rawSteps.map((instruction, idx) => ({ number: idx + 1, instruction })),
    });

    seenRecipeCodes.add(code);
    recipes.push(recipe);

    for (const { candidate, rawLabel } of pendingUnmapped) {
      const record = unmappedMap.get(candidate.code);
      if (record) {
        if (!record.seenInRecipes.includes(code)) record.seenInRecipes.push(code);
        if (!record.rawLabels.includes(rawLabel)) record.rawLabels.push(rawLabel);
      } else {
        unmappedMap.set(candidate.code, { ...candidate, seenInRecipes: [code], rawLabels: [rawLabel] });
      }
    }
  }

  recipes.sort((a, b) => a.code.localeCompare(b.code));
  const unmappedIngredients = [...unmappedMap.values()].sort((a, b) => a.code.localeCompare(b.code));

  return { recipes, unmappedIngredients, skipped };
}
