# Native Calendly checkout

Production links directly to two paid Calendly events with Stripe required at booking. Leave ANC_CHECKOUT off. The custom checkout below is dormant and is not involved in these payments.

- [Founder Call](https://calendly.com/thomas-ainativeclub/founder-call) costs US$200 for one hour.
- [Founder Sprint](https://calendly.com/thomas-ainativeclub/founder-sprint) costs US$500 for three hours across three calls within 90 days. Schedule the remaining two calls by email without charging again.
- Each event uses its own Monday–Friday 9 am–noon US Eastern schedule and Google Meet. To stop new payments, disable these events in Calendly. The older closed test events must stay closed.
- PostHog calendly_clicked and offer_selected record consented clicks only. Reconcile confirmed bookings in Calendly with Stripe payments and refunds. Count each Sprint once.

## Archived custom checkout instructions

These notes apply only if deliberately switching back to the Stripe-first release at commit 9d64194. They do not apply to the current public site.

### Founder checkout activation

The public site uses email until the switch is on and database access works. Leave ads paused through verification. Use Vercel project **ainativeclub**, Production only. Never share values in chat or commit them.

1. In the site's Supabase SQL editor, run only [the founder orders migration](supabase/migrations/20261230000000_founder_orders.sql) once. The service role alone can access the ledger. Confirm NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are configured for this project.
2. In Calendly duplicate the 60-minute initial intake event as a separate secret event, retaining the business questions. Use your connected calendar, meeting location and real availability. Keep the sandbox event closed. Check a bookable slot in the next seven days. Disable Calendly payment collection. Copy the new event type UUID from the API event URI, not the public slug.
3. In Stripe live mode, create a restricted key for Checkout Sessions read/write, Payment Intents read, Charges read and any Stripe-required dependencies for inline product prices. In Workbench create a live webhook destination for this account using https://www.ainativeclub.com/api/founders/stripe and the snapshot events checkout.session.completed, checkout.session.async_payment_succeeded and charge.refunded. Use the signing secret for this endpoint only.
4. Verify ainativeclub.com as a sending domain in Resend. Confirm the existing RESEND_API_KEY can send from this domain without replacing another brand's key. Verify replies reach the selected inbox.
5. In Vercel Project Settings → Environment Variables, enter the following for Production. Mark secrets sensitive. Keep existing unrelated values unchanged.

| Name | Value |
|---|---|
| ANC_STRIPE_KEY | Restricted live key starting rk_live_ |
| ANC_STRIPE_WEBHOOK_SECRET | Live endpoint signing secret starting whsec_ |
| ANC_CALENDLY_TOKEN | Token for event availability read and scheduling link creation |
| ANC_EVENT_ID | New initial event UUID |
| ANC_FROM | Verified sender such as human@ainativeclub.com |
| ANC_CHECKOUT | off for staging, on to accept live payments |

Redeploy after changes. With the switch off the webhook and return paths still handle existing orders when configured. GET /api/founders/status checks configuration presence and database connectivity, not credential validity. On checkout the server requires an available Calendly slot in the coming week. Slots are not reserved until booked.

## Verification and operations

- After enabling, open both offers and confirm USD 200 and USD 500 on Stripe. Cancel without paying. Do not use test cards in live mode.
- On the first authorized real order check Stripe delivery, one ledger row, one Resend email and one working single-use link. Confirm booking in Calendly. Re-delivery must reuse the link. Retry failed webhook deliveries after resolving errors.
- Arrange Sprint calls two and three manually after the previous session. Monitor paid orders without bookings manually. No scheduled nudges, Calendly booking webhooks or automatic link revocation are configured. Review refunds and disputes in Stripe and cancel affected appointments or outstanding links manually.
- PostHog payment_verified requires analytics consent and browser return. Use order_id to deduplicate. Use Stripe as the revenue source. No Google Ads purchase signal is sent. Keep ads paused until live verification and attribution are complete.
- To stop new payments, set ANC_CHECKOUT to off and redeploy. Expire outstanding unpaid Checkout Sessions in Stripe separately.
