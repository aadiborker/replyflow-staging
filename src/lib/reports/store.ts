export const stores = { woocommerce: 'WooCommerce', shopify: 'Shopify' };
export type Store = keyof typeof stores;
export const lists = {
  recovered: 'Recovered carts',
  sent: 'Reminders sent',
  pending: 'Pending reminders',
  orders: 'WhatsApp-tagged orders',
};
export type Kind = keyof typeof lists;
export type StoreSummary = {
  counts: Partial<Record<Kind, number>>;
  pending: number;
  amounts: { kind: 'recovered' | 'orders'; currency: string; value: number }[];
  trend: {
    bucket: number;
    sent: number;
    recovered: number;
    revenue: Record<string, number>;
  }[];
  products: { products: string; n: number }[];
};
export type StoreRow = {
  id: string;
  event_at: string;
  customer_name: string | null;
  phone: string | null;
  email: string | null;
  products: string | null;
  reference: string | null;
  currency: string | null;
  amount: string | null;
};
export type StorePage = { rows: StoreRow[]; next: string | null };
export function storeBounds(from: string, to: string) {
  const valid = (day: string) =>
    /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day) &&
    Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().slice(0, 10) === day;
  if (!valid(from) || !valid(to) || to < from) return null;
  const start = Date.parse(from + 'T00:00:00+05:30');
  const end = Date.parse(to + 'T00:00:00+05:30') + 86400000;
  return {
    p_start: new Date(start).toISOString(),
    p_end: new Date(end).toISOString(),
  };
}
export function headers(kind: Kind) {
  return [
    kind === 'pending' ? 'Due (IST)' : 'When (IST)',
    'Name',
    'Phone',
    'Email',
    'Reference',
    kind === 'orders' ? 'UTM campaign' : 'Products',
    'Amount',
    'Currency',
  ];
}
const ist = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
});
export function cells(row: StoreRow) {
  return [
    ist.format(new Date(row.event_at)),
    row.customer_name,
    row.phone,
    row.email,
    row.reference,
    row.products,
    row.amount,
    row.currency,
  ].map((v) => v ?? '');
}
export function cursorFor(row: StoreRow) {
  return row.event_at + '|' + row.id;
}
export function splitCursor(value: string) {
  if (!value) return { p_before: null, p_id: null };
  const [date, id, ...extra] = value.split('|');
  if (
    extra.length ||
    !date ||
    !Number.isFinite(Date.parse(date)) ||
    !id ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)
  )
    return null;
  return { p_before: date, p_id: id };
}
