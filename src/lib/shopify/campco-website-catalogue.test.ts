import { afterEach, expect, it, vi } from 'vitest';
import { fetchCampcoWebsiteCatalogue } from './campco-website-catalogue';

afterEach(() => vi.unstubAllGlobals());

it('reads all listing pages and merges memberships without credentials', async () => {
  const pages: Record<string, string> = {
    '/collections': '<a href="/collections/dark-chocolate">Dark Chocolate</a>',
    '/collections/all': '<main><a href="/products/bar">Bar</a><a href="?page=2">Next</a></main>',
    '/collections/all?page=2': '<main><a href="/products/mix">Mix</a></main>',
    '/collections/dark-chocolate': [
      '<header><a href="/products/mix">Mix</a></header>',
      '<main id="MainContent"><a href="/collections/dark-chocolate/products/bar">Bar</a>',
      '<a href="/collections/drinking-choclate/products/mix">Related drink</a></main>',
      '<footer><a href="/products/campco-calpa">Calpa</a></footer>',
    ].join(''),
  };
  const fetchPage = vi.fn(async (url: URL, options: RequestInit) => {
    expect(url.origin).toBe('https://campcocart.com');
    expect(options.headers).toBeUndefined();
    const html = pages[url.pathname + url.search];
    if (html) return new Response(html);
    const handle = url.pathname.match(/^\/products\/(bar|mix)\.js$/)?.[1];
    if (!handle) return new Response(null, { status: 404 });
    return Response.json({
      id: handle === 'bar' ? 1 : 2, handle, title: handle, available: handle === 'bar',
      featured_image: '//campcocart.com/image.png',
      variants: [{ id: 1, title: 'Default', available: handle === 'bar', price: 2500 }],
    });
  });
  vi.stubGlobal('fetch', fetchPage);
  const products = await fetchCampcoWebsiteCatalogue(new AbortController().signal);
  expect(products.map(({ handle, collections }) => ({ handle, collections }))).toEqual([
    { handle: 'bar', collections: ['dark-chocolate'] }, { handle: 'mix', collections: [] },
  ]);
  expect(products[0].priceRangeV2.minVariantPrice.amount).toBe('25.00');
  expect(products[1].available).toBe(false);
});

it('rejects an unrecognizable directory before publishing an empty catalogue', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>Maintenance</html>')));
  await expect(fetchCampcoWebsiteCatalogue(new AbortController().signal))
    .rejects.toThrow('No CAMPCO storefront collections discovered');
});

it('rejects a listing without main content even when the header links to products', async () => {
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(new Response('<a href="/collections/gift-box">Gift Boxes</a>'))
    .mockResolvedValueOnce(new Response('<header><a href="/products/kala-sona">Kala Sona</a></header>')));
  await expect(fetchCampcoWebsiteCatalogue(new AbortController().signal))
    .rejects.toThrow('collection main content is missing');
});
