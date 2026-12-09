import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  loadProductQueryRules,
  matchRetailerProduct,
  parseProductPack,
} from '../src/product-matcher.js';
import { promoteCoveredRecipes } from '../src/promote.js';
import {
  buildManualCatalogProduct,
  canonicalizeRetailerProductUrl,
  matchCopiedCandidates,
  parseCopiedPayload,
} from '../src/retailers.js';
import { isValidRetailerProductUrl, type CatalogIngredient } from '../src/schema.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const PRODUCT_QUERIES_PATH = resolve(HERE, '../config/product-queries.json');

describe('retailer product URL & pack parser', () => {
  it('validates canonical product URLs for Tesco, Dunnes, and Asia Market', () => {
    expect(isValidRetailerProductUrl('tesco', 'https://www.tesco.ie/groceries/en-IE/products/292769732')).toBe(true);
    expect(isValidRetailerProductUrl('tesco', 'https://www.tesco.ie/shop/en-IE/products/292769732')).toBe(true);
    expect(isValidRetailerProductUrl('tesco', 'https://www.tesco.ie/groceries/en-IE/products/292769732?foo=1')).toBe(false);

    expect(
      isValidRetailerProductUrl(
        'dunnes',
        'https://www.dunnesstoresgrocery.com/product/dunnes-stores-spaghetti-500g-id-100884813',
      ),
    ).toBe(true);
    expect(isValidRetailerProductUrl('dunnes', 'https://www.dunnesstoresgrocery.com/results?q=milk')).toBe(false);

    expect(isValidRetailerProductUrl('asia-market', 'https://www.asiamarket.ie/products/has-creamed-coconut-200g')).toBe(
      true,
    );
    expect(
      isValidRetailerProductUrl(
        'asia-market',
        'https://www.asiamarket.ie/products/earth-choice-chick-peas-400g?variant=395123456',
      ),
    ).toBe(true);
    expect(isValidRetailerProductUrl('asia-market', 'https://www.asiamarket.ie/search?q=tofu')).toBe(false);
  });

  it('parses metric packs, multi-packs, attached units, piece counts, and loose items cleanly', () => {
    expect(parseProductPack('HAS Pure Creamed Coconut 200g 椰糕', 'G')).toEqual({
      packQuantity: 200,
      packUnit: 'G',
      packLabel: '200 g',
    });
    expect(parseProductPack('Dunnes Stores Irish Carrots 1.5Kg', 'G')).toEqual({
      packQuantity: 1500,
      packUnit: 'G',
      packLabel: '1500 g',
    });
    expect(parseProductPack('Tesco Fresh Milk1ltr', 'ML')).toEqual({
      packQuantity: 1000,
      packUnit: 'ML',
      packLabel: '1 litre',
    });
    expect(parseProductPack('Chopped Tomatoes 4 x 400g', 'G')).toEqual({
      packQuantity: 1600,
      packUnit: 'G',
      packLabel: '4 x 400 g',
    });
    expect(parseProductPack('Tesco Free Range Eggs Large Box Of 12', 'EACH')).toEqual({
      packQuantity: 12,
      packUnit: 'EACH',
      packLabel: 'Box of 12',
    });
    expect(parseProductPack('Fresh Aubergine Loose', 'EACH')).toEqual({
      packQuantity: null,
      packUnit: null,
      packLabel: 'Loose, sold by weight',
    });
    expect(parseProductPack('Tesco Fresh Milk 1Ltr', 'G')).toBeNull();
  });
});

describe('deterministic retailer product matcher & anti-bot guard', () => {
  const rules = loadProductQueryRules(PRODUCT_QUERIES_PATH);

  it('matches genuine store products and rejects flavoured/drink/wrong-form false positives', () => {
    const creamedCoconut: CatalogIngredient = {
      code: 'solid-creamed-coconut',
      name: 'Solid creamed coconut',
      form: null,
      unit: 'G',
      vegetarian: true,
      vegan: true,
    };
    const rule = rules.get('solid-creamed-coconut')!;

    expect(
      matchRetailerProduct(
        creamedCoconut,
        rule,
        {
          retailerCode: 'asia-market',
          title: 'HAS Pure Creamed Coconut 200g 椰糕',
          productUrl: 'https://www.asiamarket.ie/products/has-pure-creamed-coconut-200g',
        },
        '2026-12-01',
      ),
    ).toEqual({
      ingredientCode: 'solid-creamed-coconut',
      retailerCode: 'asia-market',
      name: 'HAS Pure Creamed Coconut 200g 椰糕',
      productUrl: 'https://www.asiamarket.ie/products/has-pure-creamed-coconut-200g',
      packQuantity: 200,
      packUnit: 'G',
      packLabel: '200 g',
      verifiedOn: '2026-12-01',
    });

    // Reject coconut water (unit ML + excluded token) and whipping cream (global disqualifier)
    expect(
      matchRetailerProduct(
        creamedCoconut,
        rule,
        {
          retailerCode: 'asia-market',
          title: 'BAMBOOTREE Coconut Water 1L',
          productUrl: 'https://www.asiamarket.ie/products/bambootree-coconut-water-1l',
        },
        '2026-12-01',
      ),
    ).toBeNull();

    expect(
      matchRetailerProduct(
        creamedCoconut,
        rule,
        {
          retailerCode: 'asia-market',
          title: 'NATURES CHARM Coconut Whipping Cream 400g',
          productUrl: 'https://www.asiamarket.ie/products/natures-charm-coconut-whipping-cream-400g',
        },
        '2026-12-01',
      ),
    ).toBeNull();

    // Reject pickled produce, oat rice, and dry 500g chickpeas when canned/fresh/rolled is required
    expect(
      matchRetailerProduct(
        { code: 'lettuce-fresh', name: 'Lettuce', form: 'fresh', unit: 'G', vegetarian: true, vegan: true },
        rules.get('lettuce-fresh')!,
        {
          retailerCode: 'asia-market',
          title: 'GUO SHENG Pickled Lettuce 90g',
          productUrl: 'https://www.asiamarket.ie/products/guo-sheng-pickled-lettuce-90g',
        },
        '2026-12-01',
      ),
    ).toBeNull();

    expect(
      matchRetailerProduct(
        { code: 'chickpea-canned', name: 'Chickpeas', form: 'canned', unit: 'G', vegetarian: true, vegan: true },
        rules.get('chickpea-canned')!,
        {
          retailerCode: 'asia-market',
          title: 'EAST END Chickpeas 500g',
          productUrl: 'https://www.asiamarket.ie/products/east-end-chick-peas-500g',
        },
        '2026-12-01',
      ),
    ).toBeNull();
  });

  it('canonicalizes copied Dunnes & Tesco URLs and formats manual add-product entries cleanly', () => {
    expect(
      canonicalizeRetailerProductUrl(
        'https://www.dunnesstoresgrocery.com/sm/delivery/rsid/258/product/dunnes-stores-cypriot-halloumi-225g-id-100234567?entryPoint=search',
      ),
    ).toEqual({
      retailerCode: 'dunnes',
      productUrl: 'https://www.dunnesstoresgrocery.com/product/dunnes-stores-cypriot-halloumi-225g-id-100234567',
    });

    expect(
      buildManualCatalogProduct({
        ingredient: { code: 'halloumi', name: 'Halloumi', form: null, unit: 'G', vegetarian: true, vegan: false },
        rawUrl: 'https://www.tesco.ie/shop/en-IE/products/291234567?source=search',
        rawTitle: 'Tesco Cypriot Halloumi 225G',
        verifiedOn: '2026-12-01',
      }),
    ).toEqual({
      ingredientCode: 'halloumi',
      retailerCode: 'tesco',
      name: 'Tesco Cypriot Halloumi 225G',
      productUrl: 'https://www.tesco.ie/shop/en-IE/products/291234567',
      packQuantity: 225,
      packUnit: 'G',
      packLabel: '225 g',
      verifiedOn: '2026-12-01',
    });
  });

  it('keeps one best match per retailer per ingredient and prefers everyday store own-brand on tie-break', () => {
    const targetIngredients: CatalogIngredient[] = [
      { code: 'cider-vinegar', name: 'Cider vinegar', form: null, unit: 'ML', vegetarian: true, vegan: true },
      { code: 'halloumi', name: 'Halloumi', form: null, unit: 'G', vegetarian: true, vegan: false },
      { code: 'basa-fillets', name: 'Basa fillets', form: null, unit: 'EACH', vegetarian: false, vegan: false },
    ];

    const copiedItems = [
      // False positive crisps — rejected
      {
        url: 'https://www.tesco.ie/shop/en-IE/products/111111111',
        title: 'Keoghs Cider Vinegar & Sea Salt Crisps 125G',
      },
      // 3rd-party brand appears first on Tesco, everyday Tesco own-brand appears second -> Tesco own-brand wins!
      {
        url: 'https://www.tesco.ie/shop/en-IE/products/222222221',
        title: 'Yamasa Cypriot Halloumi 225G',
      },
      {
        url: 'https://www.tesco.ie/shop/en-IE/products/222222222',
        title: 'Tesco Finest Halloumi 225G',
      },
      {
        url: 'https://www.tesco.ie/shop/en-IE/products/222222223',
        title: 'Tesco Cypriot Halloumi 225G',
      },
      // Dunnes ALSO has halloumi -> kept alongside Tesco's halloumi (1 per retailer)!
      {
        url: 'https://www.dunnesstoresgrocery.com/sm/delivery/rsid/258/product/dunnes-stores-cypriot-halloumi-225g-id-100666666',
        title: 'Dunnes Stores Cypriot Halloumi 225g - Dunnes Stores',
      },
      // Bulk 500Ml appears before smaller 250Ml -> smallest packQuantity (250Ml) wins!
      {
        url: 'https://www.tesco.ie/shop/en-IE/products/333333333',
        title: 'Aspall Organic Cyder Cider Vinegar 500Ml',
      },
      {
        url: 'https://www.tesco.ie/shop/en-IE/products/333333334',
        title: 'Aspall Organic Cyder Cider Vinegar 250Ml',
      },
    ];

    const result = matchCopiedCandidates({
      candidates: copiedItems,
      ingredients: targetIngredients,
      rules,
      verifiedOn: '2026-12-02',
    });

    expect(result.unmatchedCodes).toEqual(['basa-fillets']);
    expect(result.matched).toEqual([
      {
        ingredientCode: 'cider-vinegar',
        retailerCode: 'tesco',
        name: 'Aspall Organic Cyder Cider Vinegar 250Ml',
        productUrl: 'https://www.tesco.ie/shop/en-IE/products/333333334',
        packQuantity: 250,
        packUnit: 'ML',
        packLabel: '250 ml',
        verifiedOn: '2026-12-02',
      },
      {
        ingredientCode: 'halloumi',
        retailerCode: 'tesco',
        name: 'Tesco Cypriot Halloumi 225G',
        productUrl: 'https://www.tesco.ie/shop/en-IE/products/222222223',
        packQuantity: 225,
        packUnit: 'G',
        packLabel: '225 g',
        verifiedOn: '2026-12-02',
      },
      {
        ingredientCode: 'halloumi',
        retailerCode: 'dunnes',
        name: 'Dunnes Stores Cypriot Halloumi 225g',
        productUrl: 'https://www.dunnesstoresgrocery.com/product/dunnes-stores-cypriot-halloumi-225g-id-100666666',
        packQuantity: 225,
        packUnit: 'G',
        packLabel: '225 g',
        verifiedOn: '2026-12-02',
      },
    ]);
  });
});

describe('promote pipeline for ingredients, products, and recipes', () => {
  it('promotes covered unmapped ingredients, store products, and 100%-covered recipes while holding partial recipes', () => {
    const dir = mkdtempSync(resolve(tmpdir(), 'mp-promote-'));
    try {
      const backendIngPath = resolve(dir, 'ingredients.json');
      const backendProdPath = resolve(dir, 'products.json');
      const backendRecPath = resolve(dir, 'backend-recipes.json');
      const unmappedPath = resolve(dir, 'unmapped-ingredients.json');
      const crawledProdPath = resolve(dir, 'crawled-products.json');
      const crawledRecPath = resolve(dir, 'crawled-recipes.json');

      writeFileSync(
        backendIngPath,
        JSON.stringify({
          ingredients: [
            { code: 'rice-noodles-dry', name: 'Rice noodles', form: 'dry', unit: 'G', vegetarian: true, vegan: true },
          ],
        }),
      );
      writeFileSync(
        backendProdPath,
        JSON.stringify({
          retailers: [{ code: 'asia-market', name: 'Asia Market', websiteUrl: 'https://www.asiamarket.ie' }],
          products: [],
        }),
      );
      writeFileSync(backendRecPath, JSON.stringify({ recipes: [] }));

      writeFileSync(
        unmappedPath,
        JSON.stringify({
          ingredients: [
            {
              code: 'solid-creamed-coconut',
              name: 'Solid creamed coconut',
              form: null,
              unit: 'G',
              vegetarian: true,
              vegan: true,
              seenInRecipes: ['th-coconut-noodles'],
              rawLabels: ['50g solid creamed coconut'],
            },
            {
              code: 'halloumi',
              name: 'Halloumi',
              form: null,
              unit: 'G',
              vegetarian: true,
              vegan: false,
              seenInRecipes: ['gr-halloumi-bowl'],
              rawLabels: ['200g halloumi'],
            },
          ],
        }),
      );

      writeFileSync(
        crawledProdPath,
        JSON.stringify({
          products: [
            {
              ingredientCode: 'rice-noodles-dry',
              retailerCode: 'asia-market',
              name: 'Farmer Brand Rice Stick 400g',
              productUrl: 'https://www.asiamarket.ie/products/farmer-brand-rice-stick-400g',
              packQuantity: 400,
              packUnit: 'G',
              packLabel: '400 g',
              verifiedOn: '2026-12-01',
            },
            {
              ingredientCode: 'solid-creamed-coconut',
              retailerCode: 'asia-market',
              name: 'HAS Pure Creamed Coconut 200g',
              productUrl: 'https://www.asiamarket.ie/products/has-pure-creamed-coconut-200g',
              packQuantity: 200,
              packUnit: 'G',
              packLabel: '200 g',
              verifiedOn: '2026-12-01',
            },
          ],
        }),
      );

      writeFileSync(
        crawledRecPath,
        JSON.stringify({
          recipes: [
            {
              code: 'th-coconut-noodles',
              name: 'Coconut Noodles',
              nativeName: null,
              description: 'Creamy coconut rice noodles.',
              cuisine: 'thai',
              mealTypes: ['lunch', 'dinner'],
              servings: 2,
              cookingTimeMinutes: 20,
              sourceAuthor: 'Gousto',
              sourceUrl: 'https://www.gousto.co.uk/cookbook/recipes/coconut-noodles',
              imageUrl: 'https://production-media.gousto.co.uk/cms/mood-image/noodles.jpg',
              ingredients: [
                { code: 'rice-noodles-dry', quantity: 150, unit: 'G', note: null },
                { code: 'solid-creamed-coconut', quantity: 50, unit: 'G', note: null },
              ],
              steps: [{ number: 1, instruction: 'Cook noodles and stir in coconut.' }],
            },
            {
              code: 'gr-halloumi-bowl',
              name: 'Halloumi Bowl',
              nativeName: null,
              description: 'Fried halloumi bowl.',
              cuisine: 'greek',
              mealTypes: ['dinner'],
              servings: 2,
              cookingTimeMinutes: 20,
              sourceAuthor: 'Gousto',
              sourceUrl: 'https://www.gousto.co.uk/cookbook/recipes/halloumi-bowl',
              imageUrl: null,
              ingredients: [{ code: 'halloumi', quantity: 200, unit: 'G', note: null }],
              steps: [{ number: 1, instruction: 'Fry halloumi.' }],
            },
          ],
        }),
      );

      const report = promoteCoveredRecipes({
        crawledRecipesPath: crawledRecPath,
        crawledProductsPath: crawledProdPath,
        unmappedIngredientsPath: unmappedPath,
        backendIngredientsPath: backendIngPath,
        backendProductsPath: backendProdPath,
        backendRecipesPath: backendRecPath,
      });

      expect(report).toEqual({
        promotedIngredients: ['solid-creamed-coconut'],
        promotedProducts: 2,
        promotedRecipes: ['th-coconut-noodles'],
        skippedUncoveredRecipes: [{ code: 'gr-halloumi-bowl', missingProductIngredients: ['halloumi'] }],
      });

      const savedIngs = JSON.parse(readFileSync(backendIngPath, 'utf8')).ingredients;
      expect(savedIngs).toEqual([
        { code: 'rice-noodles-dry', name: 'Rice noodles', form: 'dry', unit: 'G', vegetarian: true, vegan: true },
        {
          code: 'solid-creamed-coconut',
          name: 'Solid creamed coconut',
          form: null,
          unit: 'G',
          vegetarian: true,
          vegan: true,
        },
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('parseCopiedPayload resilience', () => {
  it('accepts object/array payloads, tolerates malformed legacy sessionStorage entries, and unwraps stringified JSON', () => {
    const raw = JSON.stringify({
      items: [
        { url: 'https://www.tesco.ie/groceries/en-IE/products/268421779', title: 'Tesco Halloumi 225G' },
        { url: '', title: 'Empty url legacy entry' },
        { url: 'https://www.tesco.ie/groceries/en-IE/products/111111111', title: '' },
        {},
      ],
    });
    expect(parseCopiedPayload(raw)).toEqual([
      { url: 'https://www.tesco.ie/groceries/en-IE/products/268421779', title: 'Tesco Halloumi 225G' },
    ]);

    // Double-encoded or single-quoted string copied from DevTools Console
    const doubleEncoded = JSON.stringify(
      JSON.stringify([{ url: 'https://www.asiamarket.ie/products/tofu-300g', title: 'Fresh Tofu 300g' }]),
    );
    expect(parseCopiedPayload(doubleEncoded)).toEqual([
      { url: 'https://www.asiamarket.ie/products/tofu-300g', title: 'Fresh Tofu 300g' },
    ]);
  });

  it('reports actionable diagnostic and Console copy() command when clipboard is not JSON', () => {
    expect(() => parseCopiedPayload('npm --prefix crawler run match-copied')).toThrow(
      /copy\(sessionStorage\.getItem\('mp_captured_products'\)\)/,
    );
  });
});
