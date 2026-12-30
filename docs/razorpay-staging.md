# Razorpay one-time Checkout on staging

ReplyFlow creates a fresh Razorpay **Order** for every monthly plan or add-on
payment. There are no Razorpay subscription plans or automatic renewals. The
backend calculates the next due date; an in-app popup appears from seven days
before expiry. Dismissing it hides it until the next day. If a payment is
missed, paid access ends at the paid-through date.

## Set up Test Mode

1. In the staging Supabase project, apply migrations
   `101_pricing_foundation.sql`, `103_razorpay_test_billing.sql`, and
   `104_one_time_monthly_checkout.sql` in order, skipping any already applied.
2. Create a Razorpay account and switch the dashboard to **Test Mode**.
   Generate a Test Key ID and Key Secret. Configure automatic payment capture.
3. In Razorpay Test Mode create a webhook at
   `https://replyflow-staging.vercel.app/api/billing/razorpay/webhook`.
   Subscribe to **payment.captured** and choose a webhook secret.
4. In the Vercel project serving that staging domain, add these environment
   variables to the environment used by its deployment:

   | Variable | Value |
   | --- | --- |
   | `RAZORPAY_KEY_ID` | Test Key ID beginning `rzp_test_` |
   | `RAZORPAY_KEY_SECRET` | Test Key Secret |
   | `RAZORPAY_WEBHOOK_SECRET` | Secret chosen for the webhook |

   Redeploy staging. Do not put secrets in GitHub or chat. No Razorpay plan IDs
   are required. ReplyFlow sends the amount in paise when it creates each order.

## Test

1. Sign in as a workspace admin, open `/billing`, and select **Actual account**.
   Buy Basic through **Test Checkout** using Razorpay's test payment details.
2. Confirm the payment is **captured** in Razorpay and the paid-through date
   appears in ReplyFlow. The Checkout response is signature checked; the
   backend also confirms the captured amount, currency and order before
   granting access. A signed `payment.captured` webhook can recover a payment
   if the browser closes after Checkout. If a test payment is manually captured
   but the webhook is missed, use **Check payment status** on Billing. ReplyFlow
   fetches captured payments for its own order and applies the payment once.
3. Buy an eligible add-on. Confirm its separate paid-through date.
4. Set a paid-through date to within seven days in staging and reload the app.
   The in-app popup should appear. Dismiss it and reload: it should stay hidden
   for that day. Renew through a fresh Checkout; the new month extends the
   current paid-through date.
5. Test a failed or abandoned Checkout. It must not extend access. Set a
   paid-through date in the past and confirm the popup still appears and paid
   features lock. A new successful payment restores them.
6. Retry a captured webhook. It must not extend access twice.

Razorpay reference: [Standard Checkout integration](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/).
