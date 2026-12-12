import { describe, expect, it } from 'vitest';
import {
  extractFoodDepartments,
  extractListingProducts,
  findCategoryMenuToggleButtons,
  findNextPageButton,
  findNextPageUrl,
} from '../src/catalog-scraper';

function parseHtml(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('catalog-scraper DOM helpers', () => {
  it('extracts Tesco product cards with clean titles and canonical URLs', () => {
    const doc = parseHtml(`
      <ul>
        <li class="product-tile">
          <a href="/groceries/en-IE/products/305987654?source=aisle">View</a>
          <h3><a href="/groceries/en-IE/products/305987654">Hellmann's Vegan Mayo 270G €3.50</a></h3>
        </li>
        <li class="product-tile">
          <a href="https://www.tesco.ie/shop/en-IE/products/299111222">Add Tesco Plant Chef Mayo 250Ml</a>
          <h3 data-auto="product-tile--title">Tesco Plant Chef Mayo 250Ml</h3>
        </li>
      </ul>
    `);

    expect(extractListingProducts(doc, 'https://www.tesco.ie/shop/en-IE/browse/food-cupboard/all')).toEqual([
      {
        url: 'https://www.tesco.ie/groceries/en-IE/products/305987654',
        title: "Hellmann's Vegan Mayo 270G",
      },
      {
        url: 'https://www.tesco.ie/shop/en-IE/products/299111222',
        title: 'Tesco Plant Chef Mayo 250Ml',
      },
    ]);
  });

  it('extracts Dunnes product links and SKU buttons while stripping store suffixes', () => {
    const doc = parseHtml(`
      <div>
        <article class="ProductCard">
          <a href="/sm/delivery/rsid/258/product/dunnes-ground-almonds-100g-id-100555444?pos=1">
            <span data-testid="ProductName">Dunnes Stores Baking Ground Almonds 100g - Dunnes Stores</span>
          </a>
        </article>
        <article class="ProductCard">
          <h2 data-testid="ProductName">Dunnes Stores Cypriot Halloumi 225g</h2>
          <button data-testid="addToCart_100777888-button-testId">Add to Cart</button>
        </article>
      </div>
    `);

    expect(extractListingProducts(doc, 'https://www.dunnesstoresgrocery.com/sm/delivery/rsid/258/')).toEqual([
      {
        url: 'https://www.dunnesstoresgrocery.com/product/dunnes-ground-almonds-100g-id-100555444',
        title: 'Dunnes Stores Baking Ground Almonds 100g',
      },
      {
        url: 'https://www.dunnesstoresgrocery.com/product/dunnes-stores-cypriot-halloumi-225g-id-100777888',
        title: 'Dunnes Stores Cypriot Halloumi 225g',
      },
    ]);
  });

  it('discovers all edible top-menu departments on Tesco and Dunnes while skipping non-edible items', () => {
    const tescoMenuDoc = parseHtml(`
      <nav>
        <a href="/shop/en-IE/browse/world-foods">World Foods</a>
        <a href="/shop/en-IE/browse/household">Household</a>
        <a href="/shop/en-IE/browse/health-and-beauty">Health &amp; Beauty</a>
        <a href="/shop/en-IE/browse/pets">Pets</a>
        <a href="/shop/en-IE/browse/baby-and-toddler">Baby &amp; Toddler</a>
      </nav>
    `);
    const tescoDepts = extractFoodDepartments(tescoMenuDoc, 'https://www.tesco.ie/', 'tesco');
    expect(tescoDepts.map((d) => d.category)).toEqual([
      'Fresh Food',
      'Bakery',
      'Frozen Food',
      'Treats & Snacks',
      'Food Cupboard',
      'Drinks',
      'World Foods',
    ]);

    const dunnesDoc = parseHtml(`
      <header>
        <button aria-expanded="false">Categories</button>
        <button aria-label="View Cart">Cart</button>
      </header>
      <nav>
        <a href="/sm/delivery/rsid/258/categories/fresh-food-id-101">Fresh Food</a>
        <a href="/sm/delivery/rsid/258/categories/pantry-id-102?ref=nav">Pantry</a>
        <a href="/sm/delivery/rsid/258/categories/bathroom-id-108">Bathroom</a>
        <a href="/sm/delivery/rsid/258/categories/bedroom-id-109">Bedroom</a>
        <a href="/sm/delivery/rsid/258/categories/baby-and-toddler-id-103">Baby &amp; Toddler</a>
        <a href="/sm/delivery/rsid/258/categories/pet-care-id-104">Pet Care</a>
        <a href="/sm/delivery/rsid/258/categories/household-and-cleaning-id-105">Household</a>
        <a href="/sm/delivery/rsid/258/categories/candles-and-fragrance-id-106">Candles</a>
        <a href="/sm/delivery/rsid/258/categories/frozen-food-id-107">Frozen Food</a>
      </nav>
    `);

    expect(findCategoryMenuToggleButtons(dunnesDoc)).toHaveLength(1);
    expect(
      extractFoodDepartments(dunnesDoc, 'https://www.dunnesstoresgrocery.com/sm/delivery/rsid/258/', 'dunnes'),
    ).toEqual([
      { url: 'https://www.dunnesstoresgrocery.com/sm/delivery/rsid/258/categories/fresh-food-id-101', category: 'Fresh Food' },
      { url: 'https://www.dunnesstoresgrocery.com/sm/delivery/rsid/258/categories/pantry-id-102', category: 'Pantry' },
      { url: 'https://www.dunnesstoresgrocery.com/sm/delivery/rsid/258/categories/frozen-food-id-107', category: 'Frozen Food' },
    ]);
  });

  it('detects anchor pagination URLs on Tesco and SPA Next buttons on Dunnes', () => {
    const activeAnchor = parseHtml(`
      <nav aria-label="Pagination">
        <a data-auto="pagination-next" href="/shop/en-IE/browse/bakery/all?count=48&amp;page=2">Next</a>
      </nav>
    `);
    expect(
      findNextPageUrl(activeAnchor, 'https://www.tesco.ie/shop/en-IE/browse/bakery/all?count=48&page=1'),
    ).toBe('https://www.tesco.ie/shop/en-IE/browse/bakery/all?count=48&page=2');

    const disabledParent = parseHtml(`
      <nav aria-label="Pagination">
        <ul>
          <li class="pagination-btn-holder disabled">
            <a aria-label="Go to next page" href="/shop/en-IE/browse/bakery/all?page=13&amp;count=48#top">Next</a>
          </li>
        </ul>
      </nav>
    `);
    expect(
      findNextPageUrl(disabledParent, 'https://www.tesco.ie/shop/en-IE/browse/bakery/all?page=13&count=48#top'),
    ).toBeNull();

    const activeButton = parseHtml(`
      <nav aria-label="Pagination">
        <button aria-label="Go to next page">Next</button>
      </nav>
    `);
    expect(findNextPageButton(activeButton)).not.toBeNull();

    const disabledButton = parseHtml(`
      <nav aria-label="Pagination">
        <button aria-label="Go to next page" disabled>Next</button>
      </nav>
    `);
    expect(findNextPageButton(disabledButton)).toBeNull();
  });
});
