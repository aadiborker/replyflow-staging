/** Columns needed by the contacts table / export — not `select('*')`. */
export const CONTACT_LIST_SELECT = [
  "id",
  "user_id",
  "account_id",
  "phone",
  "phone_normalized",
  "name",
  "email",
  "company",
  "avatar_url",
  "created_source",
  "created_at",
  "updated_at",
].join(", ");
