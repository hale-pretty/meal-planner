import { describe, expect, it } from 'vitest';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseIngredientLabel } from '../src/units.js';
import {
  deriveUnmappedIdentity,
  htmlToPlainInstruction,
  loadAliases,
  loadCatalogIngredients,
  normalizeGoustoBatch,
} from '../src/normalize.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const CATALOG_PATH = resolve(HERE, '../../backend/src/main/resources/catalog/ingredients.json');
const ALIASES_PATH = resolve(HERE, '../config/ingredient-aliases.json');

describe('strict metric unit parser', () => {
  it('parses leading and parenthetical metric masses and volumes into G and ML', () => {
    expect(parseIngredientLabel('250g British beef mince', 'beef mince', 1)).toMatchObject({
      kind: 'ok',
      quantity: 250,
      unit: 'G',
      itemName: 'beef mince',
      note: null,
    });
    expect(parseIngredientLabel('1.2 kg potatoes, peeled and diced', undefined, 1)).toMatchObject({
      kind: 'ok',
      quantity: 1200,
      unit: 'G',
      itemName: 'potatoes',
      note: 'peeled and diced',
    });
    expect(parseIngredientLabel('Finely chopped tomatoes (390g)', 'finely chopped tomatoes', 1)).toMatchObject({
      kind: 'ok',
      quantity: 390,
      unit: 'G',
      itemName: 'finely chopped tomatoes',
      note: null,
    });
    expect(parseIngredientLabel('Tomato paste (16g) x2', 'tomato paste', 2)).toMatchObject({
      kind: 'ok',
      quantity: 32,
      unit: 'G',
      itemName: 'tomato paste',
      note: '2 x 16g',
    });
    expect(parseIngredientLabel('1/2 pot of double cream (113ml)', 'double cream', 1)).toMatchObject({
      kind: 'ok',
      quantity: 113,
      unit: 'ML',
      itemName: 'double cream',
      note: '1/2 pot of double cream',
    });
  });

  it('parses whole-item counts as EACH and skips x0, skewers, or plain water lines', () => {
    expect(parseIngredientLabel('2 brioche buns', 'brioche buns', 2)).toMatchObject({
      kind: 'ok',
      quantity: 2,
      unit: 'EACH',
      itemName: 'brioche buns',
      note: null,
    });
    expect(parseIngredientLabel('Red pepper', 'red pepper', 1)).toMatchObject({
      kind: 'ok',
      quantity: 1,
      unit: 'EACH',
      itemName: 'red pepper',
      note: null,
    });
    expect(parseIngredientLabel('Tomato x2', 'tomato', 2)).toMatchObject({
      kind: 'ok',
      quantity: 2,
      unit: 'EACH',
      itemName: 'tomato',
      note: null,
    });
    expect(parseIngredientLabel('Basil (5g) x0', 'basil', 0)).toEqual({ kind: 'skip' });
    expect(parseIngredientLabel('300ml boiling water')).toEqual({ kind: 'skip' });
    expect(parseIngredientLabel('Skewers x4', 'skewers', 4)).toEqual({ kind: 'skip' });
  });

  it('deterministically converts spoons, cloves, pods, and fractional counts into G, ML, and EACH', () => {
    expect(parseIngredientLabel('1 tsp dried oregano', 'dried oregano', 1)).toMatchObject({
      kind: 'ok',
      quantity: 3,
      unit: 'G',
      itemName: 'dried oregano',
      note: '1 tsp',
    });
    expect(parseIngredientLabel('2 tbsp olive oil', 'olive oil', 1)).toMatchObject({
      kind: 'ok',
      quantity: 30,
      unit: 'ML',
      itemName: 'olive oil',
      note: '2 tbsp',
    });
    expect(parseIngredientLabel('Garam masala (1tbsp)', 'garam masala', 1)).toMatchObject({
      kind: 'ok',
      quantity: 9,
      unit: 'G',
      itemName: 'garam masala',
      note: '1 tbsp',
    });
    expect(parseIngredientLabel('2 garlic cloves', 'garlic clove', 1)).toMatchObject({
      kind: 'ok',
      quantity: 10,
      unit: 'G',
      itemName: 'garlic clove',
      note: '2 garlic cloves',
    });
    expect(parseIngredientLabel('Cardamom pod x6', 'cardamom pod', 6)).toMatchObject({
      kind: 'ok',
      quantity: 3,
      unit: 'G',
      itemName: 'cardamom pod',
      note: '6 Cardamom pod',
    });
    expect(parseIngredientLabel('1/2 lemon', 'lemon', 1)).toMatchObject({
      kind: 'ok',
      quantity: 1,
      unit: 'EACH',
      itemName: 'lemon',
      note: '1/2 lemon',
    });
    expect(parseIngredientLabel('to taste Salt', undefined, 1)).toEqual({ kind: 'skip' });
    expect(parseIngredientLabel('', undefined, 1)).toEqual({ kind: 'invalid' });
  });
});

describe('deterministic Gousto normalizer', () => {
  const catalog = loadCatalogIngredients(CATALOG_PATH);
  const aliases = loadAliases(ALIASES_PATH);

  it('accepts metric recipes with unmapped ingredients, captures finished dish imageUrl, and ignores step images', () => {
    const rawEntry = {
      data: {
        entry: {
          title: 'Creamy Tomato & Edamame Pasta',
          description: '<p>Silky tomato cream pasta with sweet <strong>edamame beans</strong>.</p>',
          cuisine: { slug: 'italian', title: 'Italian' },
          prep_times: { for_2: 20, for_4: 25 },
          categories: [{ title: 'Vegetarian', url: '/vegetarian-recipes' }],
          seo: {
            canonical: 'https://www.gousto.co.uk/cookbook/vegetarian-recipes/creamy-tomato-edamame-pasta',
            open_graph_image: 'https://production-media.gousto.co.uk/cms/mood-image/finished-dish.jpg',
          },
          portion_sizes: [
            {
              portions: 2,
              is_offered: true,
              ingredients_skus: [
                { id: 'u1', quantities: { in_box: 1 } },
                { id: 'u2', quantities: { in_box: 2 } },
                { id: 'u3', quantities: { in_box: 1 } },
                { id: 'u4', quantities: { in_box: 1 } },
                { id: 'u5-unused', quantities: { in_box: 0 } },
              ],
            },
          ],
          ingredients: [
            { gousto_uuid: 'u1', label: '200g spaghetti', name: 'spaghetti' },
            { gousto_uuid: 'u2', label: 'Tomato paste (16g) x2', name: 'tomato paste' },
            { gousto_uuid: 'u3', label: '1/2 pot of double cream (113ml)', name: 'double cream' },
            {
              gousto_uuid: 'u4',
              label: '120g blanched edamame beans',
              name: 'blanched edamame beans',
              allergens: { allergen: [{ slug: 'soya' }] },
            },
            { gousto_uuid: 'u5-unused', label: '1 tbsp non-metric ignored when in_box=0', name: 'ignored' },
          ],
          cooking_instructions: [
            {
              order: 2,
              instruction: '<p>Stir in the <strong>cream</strong> and simmer 3 min.</p>',
              media: { images: [{ image: 'https://production-media.gousto.co.uk/cms/recipe-step-image/step2.jpg' }] },
            },
            {
              order: 1,
              instruction: '<p>Boil the <strong>spaghetti<span class="text-danger">[s]</span></strong> for 8-10 min.</p>',
              media: { images: [{ image: 'https://production-media.gousto.co.uk/cms/recipe-step-image/step1.jpg' }] },
            },
          ],
        },
      },
    };

    const result = normalizeGoustoBatch([{ slug: 'creamy-tomato-edamame-pasta', raw: rawEntry }], catalog, aliases);
    expect(result.skipped).toBe(0);
    expect(result.recipes).toHaveLength(1);
    const recipe = result.recipes[0];
    expect(recipe.code).toBe('it-creamy-tomato-edamame-pasta');
    expect(recipe.imageUrl).toBe('https://production-media.gousto.co.uk/cms/mood-image/finished-dish.jpg');
    expect(JSON.stringify(recipe)).not.toContain('recipe-step-image');
    expect(recipe.ingredients).toEqual([
      { code: 'wheat-pasta-dry', quantity: 200, unit: 'G', note: null },
      { code: 'tomato-paste', quantity: 32, unit: 'G', note: '2 x 16g' },
      { code: 'cream', quantity: 113, unit: 'ML', note: '1/2 pot of double cream' },
      { code: 'blanched-edamame-beans', quantity: 120, unit: 'G', note: null },
    ]);
    expect(recipe.steps).toEqual([
      { number: 1, instruction: 'Boil the spaghetti(s) for 8-10 min.' },
      { number: 2, instruction: 'Stir in the cream and simmer 3 min.' },
    ]);
    expect(result.unmappedIngredients).toEqual([
      {
        code: 'blanched-edamame-beans',
        name: 'Blanched edamame beans',
        form: null,
        unit: 'G',
        vegetarian: true,
        vegan: true,
        seenInRecipes: ['it-creamy-tomato-edamame-pasta'],
        rawLabels: ['120g blanched edamame beans'],
      },
    ]);
  });

  it('converts piece-counted catalog produce (e.g. 1 brown onion -> 120 G onion-fresh) instead of rejecting', () => {
    const rawEntry = {
      data: {
        entry: {
          title: 'Onion Soup',
          description: 'Soup.',
          cuisine: { slug: 'french' },
          prep_times: { for_2: 30 },
          portion_sizes: [{ portions: 2, is_offered: true, ingredients_skus: [{ id: 'o1', quantities: { in_box: 1 } }] }],
          ingredients: [{ gousto_uuid: 'o1', label: '1 brown onion', name: 'brown onion' }],
          cooking_instructions: [{ order: 1, instruction: 'Cook onion.' }],
        },
      },
    };
    const result = normalizeGoustoBatch([{ slug: 'onion-soup', raw: rawEntry }], catalog, aliases);
    expect(result.skipped).toBe(0);
    expect(result.recipes).toHaveLength(1);
    expect(result.recipes[0].ingredients).toEqual([
      { code: 'onion-fresh', quantity: 120, unit: 'G', note: '1 brown onion' },
    ]);
    expect(
      htmlToPlainInstruction('<p>Boil a kettle</p><p>Add 1 tsp <span class="text-danger">[2 tsp]</span> sugar &amp; onion<span class="text-danger">[s]</span></p>'),
    ).toBe('Boil a kettle. Add 1 tsp sugar & onion(s).');
  });

  it('preserves vegan=true on explicit plant-based or vegan ingredients like mayonnaise or cheese', () => {
    expect(deriveUnmappedIdentity('Plant-based mayonnaise (25ml)', 'ML', [], false, false)).toMatchObject({
      code: 'plant-based-mayonnaise',
      vegetarian: true,
      vegan: true,
    });
    expect(deriveUnmappedIdentity('Mayonnaise (25ml)', 'ML', ['egg'], false, false)).toMatchObject({
      code: 'mayonnaise',
      vegetarian: true,
      vegan: false,
    });
  });
});
