import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchShopifyCatalogue } from './catalogue';
import { isShopifyCatalogueRefreshDue, latestCatalogueSyncSlot } from './catalogue-sync';

function page(field: string, nodes: unknown[], endCursor: string | null = null) {
  return Response.json({
    data: { [field]: { nodes, pageInfo: { hasNextPage: endCursor !== null, endCursor } } },
  });
}

const product = {
  id: 'gid://shopify/Product/1',
  title: 'Campco Milk Chocomass',
  handle: 'milk-chocomass',
  status: 'ACTIVE',
  onlineStoreUrl: 'https://campcocart.com/products/milk-chocomass',
  category: null,
  featuredImage: null,
  priceRangeV2: {
    minVariantPrice: { amount: '100.00', currencyCode: 'INR' },
    maxVariantPrice: { amount: '100.00', currencyCode: 'INR' },
  },
};

const variant = {
  id: 'gid://shopify/ProductVariant/1',
  title: 'Default Title',
  price: '100.00',
  image: null,
  product: { id: product.id },
};

afterEach(() => vi.unstubAllGlobals());

describe('Shopify catalogue import', () => {
  it('imports published products, follows variant pagination and picks up a category change', async () => {
    const unpublished = { ...product, id: 'gid://shopify/Product/2', onlineStoreUrl: null };
    const category = { id: 'category-1', name: 'Baking Chocolate', fullName: 'Food > Baking Chocolate' };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(page('products', [product, unpublished]))
      .mockResolvedValueOnce(page('productVariants', [variant], 'next'))
      .mockResolvedValueOnce(page('productVariants', [{ ...variant, id: 'variant-2' }]))
      .mockResolvedValueOnce(page('collections', []))
      .mockResolvedValueOnce(page('products', [{ ...product, category }]))
      .mockResolvedValueOnce(page('productVariants', [variant]))
      .mockResolvedValueOnce(page('collections', []));
    vi.stubGlobal('fetch', fetchMock);
    const signal = new AbortController().signal;

    const before = await fetchShopifyCatalogue('campco.myshopify.com', 'test-token', signal);
    const after = await fetchShopifyCatalogue('campco.myshopify.com', 'test-token', signal);

    expect(before).toHaveLength(1);
    expect(before[0]).toMatchObject({ id: product.id, section: null });
    expect(before[0].variants).toHaveLength(2);
    expect(JSON.parse(fetchMock.mock.calls[2][1].body).variables.after).toBe('next');
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({
      id: product.id,
      category,
      section: { id: 'baking-ingredients', title: 'Baking Ingredients' },
    });
  });

  it('imports exact collection membership without adding draft or unrelated products', async () => {
    const second = { ...product, id: 'gid://shopify/Product/2', handle: 'unrelated' };
    const collection = { id: 'gid://shopify/Collection/10', title: 'Gift Box', handle: 'gift-box' };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(page('products', [product, second]))
      .mockResolvedValueOnce(page('productVariants', [variant, { ...variant, product: { id: second.id } }]))
      .mockResolvedValueOnce(page('collections', [collection]))
      .mockResolvedValueOnce(Response.json({
        data: { collection: { products: {
          nodes: [{ id: product.id }, { id: 'gid://shopify/Product/3' }],
          pageInfo: { hasNextPage: true, endCursor: 'membership-next' },
        } } },
      }))
      .mockResolvedValueOnce(Response.json({
        data: { collection: { products: {
          nodes: [], pageInfo: { hasNextPage: false, endCursor: null },
        } } },
      }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await fetchShopifyCatalogue('campco.myshopify.com', 'test-token', new AbortController().signal);
    expect(result.map(({ shopifyCollections }) => shopifyCollections)).toEqual([[collection], []]);
    expect(JSON.parse(fetchMock.mock.calls[4][1].body).variables).toEqual({
      id: collection.id, after: 'membership-next',
    });
  });

  it('rejects an incomplete import even after a successful first page', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(page('products', [product], 'next'))
      .mockResolvedValueOnce(Response.json({ errors: [{ message: 'Throttled' }] })));
    await expect(fetchShopifyCatalogue('campco.myshopify.com', 'test-token', new AbortController().signal))
      .rejects.toThrow('incomplete catalogue');
  });
});

describe('nightly catalogue schedule', () => {
  it('starts a new daily slot at 02:00 in India', () => {
    expect(latestCatalogueSyncSlot(new Date('2026-11-30T01:59:59+05:30')))
      .toBe(Date.parse('2026-11-29T02:00:00+05:30'));
    expect(latestCatalogueSyncSlot(new Date('2026-11-30T02:00:00+05:30')))
      .toBe(Date.parse('2026-11-30T02:00:00+05:30'));
  });
});

it('refreshes on a new Shopify event, preserves a pending event during an import, and respects retry backoff', () => {
  const now = new Date('2026-12-01T10:00:00Z');
  const state = { next_attempt_at: '2026-12-02T10:00:00Z', refreshed_revision: 7, last_error: null };
  expect(isShopifyCatalogueRefreshDue(now, state, 7)).toBe(false);
  expect(isShopifyCatalogueRefreshDue(now, state, 8)).toBe(true);
  expect(isShopifyCatalogueRefreshDue(now, { ...state, refreshed_revision: null }, 0)).toBe(true);
  expect(isShopifyCatalogueRefreshDue(now, { ...state, last_error: 'Throttled' }, 8)).toBe(false);
  expect(isShopifyCatalogueRefreshDue(new Date(state.next_attempt_at), state, 7)).toBe(true);
});
