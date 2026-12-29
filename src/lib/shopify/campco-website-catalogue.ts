import type { ShopifyCatalogueProduct } from './catalogue';
import { setTimeout as delay } from 'node:timers/promises';

export const CAMPCO_SITE = 'https://campcocart.com';
export const CAMPCO_SNAPSHOT_KEY = { site: 'campcocart.com' };
export const CAMPCO_SNAPSHOT_TABLE = 'campco_website_catalogue';

export type CampcoWebsiteProduct = ShopifyCatalogueProduct & {
  collections: string[];
  available: boolean;
};

function pageLinks(html: string, base: URL): URL[] {
  const links: URL[] = [];
  for (const match of html.matchAll(/<a\b[^>]*\s+href\s*=\s*["']([^"']+)["']/gi)) {
    try {
      const url = new URL(match[1].replace(/&amp;|&#38;/gi, '&'), base);
      if (url.origin === CAMPCO_SITE) links.push(url);
    } catch {
      continue;
    }
  }
  return links;
}

async function getPage(url: URL, signal: AbortSignal) {
  await delay(550, undefined, { signal });
  let result = await fetch(url, { cache: 'no-store', redirect: 'error', signal });
  for (let retry = 0; result.status === 429 && retry < 2; retry++) {
    const retryAfter = result.headers.get('retry-after');
    const seconds = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) : null;
    const retryAt = seconds === null && retryAfter ? Date.parse(retryAfter) : NaN;
    const wait = seconds !== null ? seconds * 1000 : retryAt - Date.now();
    await result.body?.cancel();
    const backoff = Number.isFinite(wait) ? Math.min(Math.max(wait, 1000), 180_000) : 2000 * (retry + 1);
    await delay(backoff, undefined, { signal });
    result = await fetch(url, { cache: 'no-store', redirect: 'error', signal });
  }
  if (!result.ok) throw new Error(`CAMPCO storefront request failed (${result.status}) for ${url.pathname}`);
  return result;
}

async function collectHandles(collection: string, signal: AbortSignal) {
  const path = `/collections/${collection}`;
  const handles = new Set<string>();
  let lastPage = 1;
  for (let page = 1; page <= lastPage; page++) {
    const url = new URL(path, CAMPCO_SITE);
    if (page > 1) url.searchParams.set('page', String(page));
    const html = await (await getPage(url, signal)).text();
    // The global navigation also links directly to retail products.
    // Only links in the collection's main content can establish membership.
    const listing = html.match(/<main\b[^>]*>([\s\S]*?)<\/main\s*>/i)?.[1];
    if (listing === undefined) {
      throw new Error(`CAMPCO collection main content is missing for ${collection}`);
    }
    const before = handles.size;
    for (const link of pageLinks(listing, url)) {
      const product = link.pathname.match(/^(?:\/collections\/([a-z0-9-]+))?\/products\/([a-z0-9-]+)\/?$/i);
      if (product && (!product[1] || product[1] === collection)) handles.add(product[2]);
      if (link.pathname === path) {
        const linkedPage = Number(link.searchParams.get('page'));
        if (Number.isSafeInteger(linkedPage)) lastPage = Math.max(lastPage, linkedPage);
      }
    }
    if (page === 1 && handles.size === 0 && !/\b0\s+products?\b/i.test(listing)) {
      throw new Error(`CAMPCO collection listing could not be verified for ${collection}`);
    }
    if (lastPage > 100 || (page > 1 && before === handles.size)) {
      throw new Error(`CAMPCO collection pagination could not be verified for ${collection}`);
    }
  }
  return handles;
}

type StorefrontProduct = {
  id: number;
  title: string;
  handle: string;
  available: boolean;
  featured_image: string | null;
  variants: { id: number; title: string; price: number; available: boolean }[];
};

function imageUrl(value: string | null) {
  if (!value) return null;
  const url = new URL(value, CAMPCO_SITE);
  return url.protocol === 'https:' ? { url: url.href, altText: null } : null;
}

async function importProduct(handle: string, collections: string[], signal: AbortSignal): Promise<CampcoWebsiteProduct> {
  const productUrl = new URL(`/products/${handle}`, CAMPCO_SITE);
  const response = await getPage(new URL(`${productUrl}.js`), signal);
  const product = await response.json() as StorefrontProduct;
  if (product.handle !== handle || !Number.isSafeInteger(product.id) || !product.title ||
      typeof product.available !== 'boolean' || !product.variants?.length ||
      product.variants.some((variant) => !Number.isSafeInteger(variant.price) || variant.price < 0)) {
    throw new Error(`Invalid CAMPCO storefront product ${handle}`);
  }
  const available = product.variants.filter((variant) => variant.available);
  const prices = (available.length ? available : product.variants).map((variant) => variant.price);
  const money = (price: number) => ({ amount: (price / 100).toFixed(2), currencyCode: 'INR' });
  return {
    id: String(product.id),
    title: product.title,
    handle,
    onlineStoreUrl: productUrl.href,
    category: null,
    section: null,
    collections,
    available: product.available,
    featuredImage: imageUrl(product.featured_image),
    priceRangeV2: { minVariantPrice: money(Math.min(...prices)), maxVariantPrice: money(Math.max(...prices)) },
    variants: product.variants.map((variant) => ({
      id: String(variant.id), title: variant.title, price: money(variant.price).amount, image: null,
    })),
  };
}

export async function fetchCampcoWebsiteCatalogue(signal: AbortSignal): Promise<CampcoWebsiteProduct[]> {
  const directory = new URL('/collections', CAMPCO_SITE);
  const directoryHtml = await (await getPage(directory, signal)).text();
  const discovered = pageLinks(directoryHtml, directory).flatMap((link) => {
    const handle = link.pathname.match(/^\/collections\/([a-z0-9-]+)\/?$/i)?.[1];
    return handle && !['all', 'frontpage'].includes(handle) ? [handle] : [];
  });
  if (!discovered.length) throw new Error('No CAMPCO storefront collections discovered');

  const members = new Map<string, string[]>();
  const all = await collectHandles('all', signal);
  for (const handle of all) members.set(handle, []);
  if (!all.size) throw new Error('CAMPCO storefront product listing is empty');

  for (const collection of new Set(discovered)) {
    for (const handle of await collectHandles(collection, signal)) {
      const collections = members.get(handle) ?? [];
      collections.push(collection);
      members.set(handle, collections);
    }
  }

  const products = new Map<string, CampcoWebsiteProduct>();
  for (const [handle, collections] of members) {
    const product = await importProduct(handle, collections, signal);
    const existing = products.get(product.id);
    if (existing) existing.collections = [...new Set([...existing.collections, ...product.collections])];
    else products.set(product.id, product);
  }
  return [...products.values()];
}
