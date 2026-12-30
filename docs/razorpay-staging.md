# Razorpay Test Mode on ReplyFlow staging

This integration accepts only `rzp_test_` keys. It sells monthly plans and
monthly add-ons. The wallet is separate and remains unavailable.

## One-time setup

1. Create or sign in to a Razorpay account and switch the dashboard to **Test Mode**.
   Generate a Test Mode Key ID and Key Secret. Keep the secret in Vercel, not Git.
2. In the **staging Supabase project**, apply
   `supabase/migrations/103_razorpay_test_billing.sql` after migration 101.
3. Create these six Razorpay **Test Mode** plans. Each must use INR, period
   **monthly**, and interval **1**:

   | Vercel variable | Amount per month |
   | --- | ---: |
   | `RAZORPAY_PLAN_BASIC` | ₹1,500 |
   | `RAZORPAY_PLAN_PRO` | ₹3,500 |
   | `RAZORPAY_PLAN_PREMIUM` | ₹9,000 |
   | `RAZORPAY_PLAN_VISUAL_FLOWS` | ₹2,500 |
   | `RAZORPAY_PLAN_AI_AGENT` | ₹1,350 |
   | `RAZORPAY_PLAN_EXTRA_AGENT` | ₹750 |

4. In Razorpay Test Mode, create a webhook pointing to
   `https://replyflow-staging.vercel.app/api/billing/razorpay/webhook`. Choose a
   new webhook secret. Subscribe to `subscription.charged`,
   `subscription.pending`, `subscription.halted`, `subscription.cancelled`, and
   `subscription.completed`.
5. Set the six plan IDs plus `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and
   `RAZORPAY_WEBHOOK_SECRET` in the Vercel environment that serves the staging
   domain. Redeploy. Do not use live keys or share secrets in chat.

The app checks Razorpay's plan amount and monthly interval before creating a
subscription. Checkout stays disabled until all test settings are present.

## Test the flow

1. Sign in as a workspace admin and open `/billing`. Select **Actual account**.
   Buy Basic through **Test Checkout** with Razorpay's [test payment
   details](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/).
2. Check Razorpay's subscription and webhook delivery logs. After the
   `subscription.charged` event, refresh billing. Confirm the plan, paid-through
   date, and feature access. A Checkout success message alone does not grant access.
3. Buy an eligible monthly add-on. Confirm it appears in ReplyFlow and in the
   Razorpay Test Mode subscriptions list.
4. Use **Charge this now** in Razorpay Test Mode to simulate renewal. Confirm
   the paid-through date advances once. Retry the same webhook and confirm it
   does not advance twice.
5. Simulate a failed charge. Confirm `pending` preserves any already-paid time,
   then access locks after the paid-through date. Test recovery with a successful
   charge and `halted` after retries are exhausted.
6. Cancel an add-on and the base plan in ReplyFlow. Verify Razorpay shows
   cancellation at cycle end, access lasts only through the paid period, and
   no further renewal is charged.
7. If a webhook delivery fails, inspect its delivery log and retry it after
   fixing the cause. The webhook handler rejects bad signatures and records
   event IDs to avoid duplicate updates.

Razorpay limits later test debits on a card token to three days after token
creation. Run renewal and failure tests soon after the initial test payment.

References: [Test subscriptions](https://razorpay.com/docs/payments/subscriptions/test/),
[subscription webhooks](https://razorpay.com/docs/webhooks/subscriptions/),
[cancel a subscription](https://razorpay.com/docs/api/payments/subscriptions/cancel-subscription/).
