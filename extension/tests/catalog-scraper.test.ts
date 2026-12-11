import { describe, expect, it } from 'vitest';
import {
  extractFoodDepartments,
  extractListingProducts,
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

    expect(extractListingProducts(doc, 'https://www.tesco.ie/groceries/en-IE/shop/food-cupboard/all')).toEqual([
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

  it('discovers food departments and filters out non-food categories on Dunnes', () => {
    const tescoDepts = extractFoodDepartments(parseHtml('<div></div>'), 'https://www.tesco.ie/', 'tesco');
    expect(tescoDepts.map((d) => d.category)).toEqual([
      'Fresh Food',
      'Bakery',
      'Food Cupboard',
      'Frozen Food',
      'Drinks',
    ]);

    const dunnesDoc = parseHtml(`
      <nav>
        <a href="/sm/delivery/rsid/258/categories/fresh-food-id-101">Fresh Food</a>
        <a href="/sm/delivery/rsid/258/categories/pantry-id-102?ref=nav">Pantry</a>
        <a href="/sm/delivery/rsid/258/categories/baby-and-toddler-id-103">Baby &amp; Toddler</a>
        <a href="/sm/delivery/rsid/258/categories/pet-care-id-104">Pet Care</a>
        <a href="/sm/delivery/rsid/258/categories/household-and-cleaning-id-105">Household</a>
        <a href="/sm/delivery/rsid/258/categories/wine-and-beer-id-106">Wine &amp; Beer</a>
        <a href="/sm/delivery/rsid/258/categories/frozen-food-id-107">Frozen Food</a>
      </nav>
    `);

    expect(
      extractFoodDepartments(dunnesDoc, 'https://www.dunnesstoresgrocery.com/sm/delivery/rsid/258/', 'dunnes'),
    ).toEqual([
      { url: 'https://www.dunnesstoresgrocery.com/sm/delivery/rsid/258/categories/fresh-food-id-101', category: 'Fresh Food' },
      { url: 'https://www.dunnesstoresgrocery.com/sm/delivery/rsid/258/categories/pantry-id-102', category: 'Pantry' },
      { url: 'https://www.dunnesstoresgrocery.com/sm/delivery/rsid/258/categories/frozen-food-id-107', category: 'Frozen Food' },
    ]);
  });

  it('detects active Next pagination links/buttons and returns null on final page', () => {
    const activeAnchor = parseHtml(`
      <nav aria-label="Pagination">
        <a data-auto="pagination-next" href="/groceries/en-IE/shop/bakery/all?count=48&amp;page=2">Next</a>
      </nav>
    `);
    expect(
      findNextPageUrl(activeAnchor, 'https://www.tesco.ie/groceries/en-IE/shop/bakery/all?count=48&page=1'),
    ).toBe('https://www.tesco.ie/groceries/en-IE/shop/bakery/all?count=48&page=2');

    const disabledAnchor = parseHtml(`
      <nav aria-label="Pagination">
        <a data-auto="pagination-next" aria-disabled="true" href="/groceries/en-IE/shop/bakery/all?page=2">Next</a>
      </nav>
    `);
    expect(findNextPageUrl(disabledAnchor, 'https://www.tesco.ie/groceries/en-IE/shop/bakery/all?page=2')).toBeNull();

    const activeButton = parseHtml(`
      <nav aria-label="Pagination">
        <button aria-label="Go to next page">Next</button>
      </nav>
    `);
    expect(
      findNextPageUrl(
        activeButton,
        'https://www.dunnesstoresgrocery.com/sm/delivery/rsid/258/categories/pantry-id-102?page=3',
      ),
    ).toBe('https://www.dunnesstoresgrocery.com/sm/delivery/rsid/258/categories/pantry-id-102?page=4');
  });
});
