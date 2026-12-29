/**
 * Column lists for `whatsapp_config` — avoid `select('*')` so encrypted
 * tokens and unused columns are not pulled (or shipped to the browser)
 * on every send / webhook / settings load.
 */

/** Server send / media / webhook paths that need to decrypt the token. */
export const WHATSAPP_CONFIG_SEND_SELECT =
  'id, account_id, phone_number_id, access_token';

/** Settings UI — never include access_token / verify_token ciphertext. */
export const WHATSAPP_CONFIG_CLIENT_SELECT = [
  'id',
  'account_id',
  'user_id',
  'phone_number_id',
  'waba_id',
  'status',
  'registered_at',
  'subscribed_apps_at',
  'last_registration_error',
  'connected_at',
].join(', ');

/** Broadcast worker: only fields the send loop reads. */
export const BROADCAST_SEND_SELECT = [
  'id',
  'account_id',
  'template_name',
  'template_language',
  'template_variables',
  'audience_filter',
  'status',
  'send_run_id',
  'send_window_enabled',
  'send_window_start',
  'send_window_end',
  'send_window_timezone',
].join(', ');

/** Contact embed used while claiming/sending broadcast recipients. */
export const BROADCAST_CONTACT_EMBED =
  'id, phone, name, email, company';
