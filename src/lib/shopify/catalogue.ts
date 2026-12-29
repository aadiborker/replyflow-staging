import { getShopifyApiVersion } from './config';
import { normalizeShopDomain } from './shop';

type Product = {
  id: string;
  title: string;
  handle: string;
  status: string;
  onlineStoreUrl: string | null;
  category: { id: string; name: string; fullName: string } | null;
  featuredImage: { url: string; altText: string | null } | null;
  priceRangeV2: {
    minVariantPrice: { amount: string; currencyCode: string };
    maxVariantPrice: { amount: string; currencyCode: string };
  };
};

type Variant = {
  id: string;
  title: string;
  price: string;
  image: { url: string; altText: string | null } | null;
  product: { id: string };
};

export type ShopifyCatalogueProduct = Omit<Product, 'status' | 'onlineStoreUrl'> & {
  onlineStoreUrl: string;
  variants: Omit<Variant, 'product'>[];
  section: { id: string; title: string } | null;
  shopifyCollections?: ShopifyCatalogueCollection[];
};

type ShopifyCatalogueCollection = { id: string; title: string; handle: string };

const sectionGroups = [
  { id: 'chocolate-candy', title: 'Chocolate & Candy', categories: ['Chocolate', 'Candy', 'Chocolate Bars & Tablets', 'Chocolate Gift Boxes'] },
  { id: 'drinking-chocolate', title: 'Drinking Chocolate', categories: ['Hot Chocolate Mixes'] },
  { id: 'baking-ingredients', title: 'Baking Ingredients', categories: ['Cooking & Baking Ingredients', 'Baking Chips', 'Baking Chocolate', 'Baking Powder'] },
  { id: 'oils-spices', title: 'Cooking Oils & Spices', categories: ['Cooking Oils', 'Coconut Oil', 'Pepper'] },
  { id: 'snacks', title: 'Snacks', categories: ['Cereal & Granola Bars', 'Cakes', 'Cookies', 'Snack Cakes'] },
];

function catalogueSection(category: Product['category']): ShopifyCatalogueProduct['section'] {
  if (!category || category.name === 'Uncategorized') return null;
  const group = sectionGroups.find(({ categories }) => categories.includes(category.name));
  return group ? { id: group.id, title: group.title } : { id: category.id, title: category.name };
}

type Connection<T> = {
  nodes: T[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
};

const PRODUCTS_QUERY = `query CatalogueProducts($after: String) {
  products(first: 100, after: $after, query: "status:active") {
    nodes {
      id title handle status onlineStoreUrl
      category { id name fullName }
      featuredImage { url altText }
      priceRangeV2 {
        minVariantPrice { amount currencyCode }
        maxVariantPrice { amount currencyCode }
      }
    }
    pageInfo { hasNextPage endCursor }
  }
}`;

const VARIANTS_QUERY = `query CatalogueVariants($after: String) {
  productVariants(first: 100, after: $after) {
    nodes { id title price image { url altText } product { id } }
    pageInfo { hasNextPage endCursor }
  }
}`;

const COLLECTIONS_QUERY = `query CatalogueCollections($after: String) {
  collections(first: 100, after: $after, query: "published_status:published") {
    nodes { id title handle }
    pageInfo { hasNextPage endCursor }
  }
}`;

const COLLECTION_PRODUCTS_QUERY = `query CatalogueCollectionProducts($id: ID!, $after: String) {
  collection(id: $id) {
    products(first: 100, after: $after) {
      nodes { id }
      pageInfo { hasNextPage endCursor }
    }
  }
}`;

async function* readPages<T>(
  url: string,
  token: string,
  query: string,
  field: string,
  signal: AbortSignal,
  collectionId?: string,
): AsyncGenerator<T> {
  let after: string | null = null;
  const cursors = new Set<string>();

  for (;;) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
      body: JSON.stringify({ query, variables: collectionId ? { id: collectionId, after } : { after } }),
      cache: 'no-store',
      redirect: 'error',
      signal,
    });
    if (!response.ok) throw new Error(`Shopify catalogue ${field} request failed (${response.status})`);
    const result = await response.json() as {
      data?: Record<string, Connection<T>> & { collection?: { products: Connection<T> } | null };
      errors?: unknown[];
    };
    const page = collectionId ? result.data?.collection?.products : result.data?.[field];
    if (result.errors?.length || !Array.isArray(page?.nodes) ||
        typeof page.pageInfo?.hasNextPage !== 'boolean') {
      throw new Error(`Shopify returned an incomplete catalogue ${field} page`);
    }
    yield* page.nodes;
    if (!page.pageInfo.hasNextPage) return;
    const cursor = page.pageInfo.endCursor;
    if (!cursor || cursors.has(cursor)) {
      throw new Error(`Shopify catalogue ${field} pagination did not advance`);
    }
    cursors.add(cursor);
    after = cursor;
  }
}

export async function fetchShopifyCatalogue(
  shop: string,
  token: string,
  signal: AbortSignal,
): Promise<ShopifyCatalogueProduct[]> {
  const domain = normalizeShopDomain(shop);
  if (!domain) throw new Error('Invalid Shopify catalogue shop domain');
  const url = `https://${domain}/admin/api/${getShopifyApiVersion()}/graphql.json`;
  const products = new Map<string, ShopifyCatalogueProduct>();

  for await (const product of readPages<Product>(url, token, PRODUCTS_QUERY, 'products', signal)) {
    const { status, onlineStoreUrl, ...details } = product;
    if (status === 'ACTIVE' && onlineStoreUrl) {
      products.set(product.id, {
        ...details,
        onlineStoreUrl,
        variants: [],
        section: catalogueSection(product.category),
      });
    }
  }

  if (products.size > 0) {
    for await (const variant of readPages<Variant>(url, token, VARIANTS_QUERY, 'productVariants', signal)) {
      const { product, ...details } = variant;
      products.get(product.id)?.variants.push(details);
    }
    if ([...products.values()].some((product) => product.variants.length === 0)) {
      throw new Error('Shopify returned a published product without variants during catalogue sync');
    }
  }
  for (const product of products.values()) product.shopifyCollections = [];
  if (products.size > 0) {
    for await (const collection of readPages<ShopifyCatalogueCollection>(url, token, COLLECTIONS_QUERY, 'collections', signal)) {
      for await (const member of readPages<{ id: string }>(
        url, token, COLLECTION_PRODUCTS_QUERY, 'collection products', signal, collection.id,
      )) {
        products.get(member.id)?.shopifyCollections?.push(collection);
      }
    }
  }
  return [...products.values()];
}
