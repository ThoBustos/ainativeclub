import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";
import { Resend } from "resend";
import { randomUUID } from "node:crypto";
import {
  offers,
  origin,
  digest,
  paidOrder,
  calendarLink,
  hasOpening,
} from "@/lib/founder-orders";
export const runtime = "nodejs";
export const maxDuration = 30;
const reply = (data: object, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const unavailable = () => reply({ enabled: false }, 503);
function config() {
  const {
    ANC_STRIPE_KEY: key,
    ANC_STRIPE_WEBHOOK_SECRET: secret,
    ANC_CALENDLY_TOKEN: token,
    ANC_EVENT_ID: event,
    ANC_FROM: from,
    RESEND_API_KEY: mailKey,
    NEXT_PUBLIC_SUPABASE_URL: url,
    SUPABASE_SERVICE_ROLE_KEY: dbKey,
  } = process.env;
  if (
    !key?.startsWith("rk_live_") ||
    !secret?.startsWith("whsec_") ||
    !token ||
    event === "811fc722-cd37-4cc6-a9ec-1ff2285eb7ee" ||
    !event?.match(/^[0-9a-f-]{36}$/i) ||
    !from?.match(/^[\w.+-]+@ainativeclub\.com$/i) ||
    !mailKey ||
    !url ||
    !dbKey
  )
    return;
  return {
    key,
    secret,
    token,
    event,
    from,
    mailKey,
    db: createClient(url, dbKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    }),
  };
}
type Config = NonNullable<ReturnType<typeof config>>;
async function ready(c: Config) {
  if (
    process.env.ANC_CHECKOUT !== "on" ||
    process.env.VERCEL_ENV !== "production"
  )
    return false;
  const { error } = await c.db
    .from("founder_orders")
    .select("id", { head: true })
    .limit(1);
  return !error;
}
export async function GET() {
  try {
    const c = config();
    return reply({ enabled: !!c && (await ready(c)) });
  } catch {
    return unavailable();
  }
}
async function fulfill(
  c: Config,
  stripe: Stripe,
  s: Stripe.Checkout.Session,
  sendEmail = false,
) {
  const o = paidOrder(s, true);
  if (!o) return reply({ invalid: true }, 403);
  const pi = await stripe.paymentIntents.retrieve(o.payment, {
    expand: ["latest_charge"],
  });
  const charge = pi.latest_charge;
  if (
    pi.status !== "succeeded" ||
    !charge ||
    typeof charge === "string" ||
    charge.refunded ||
    charge.disputed
  )
    return reply({ invalid: true }, 403);
  const orders = () => c.db.from("founder_orders");
  const { error } = await orders().upsert(
    { id: o.id, payment: o.payment, offer: o.offer },
    { onConflict: "id", ignoreDuplicates: true },
  );
  if (error) throw error;
  const lease = randomUUID();
  const lock = await orders()
    .update({ lease, locked_until: new Date(Date.now() + 45000).toISOString() })
    .eq("id", o.id)
    .eq("refunded", false)
    .lte("locked_until", new Date().toISOString())
    .select()
    .maybeSingle();
  if (lock.error) throw lock.error;
  if (!lock.data) return reply({ pending: true }, 503);
  const save = async (fields: Record<string, unknown>) => {
    const { error } = await orders()
      .update(fields)
      .eq("id", o.id)
      .eq("lease", lease)
      .eq("refunded", false)
      .select("id")
      .single();
    if (error) throw error;
  };
  try {
    let link = lock.data.booking_url;
    if (!link) {
      link = await calendarLink(c.token, c.event);
      await save({ booking_url: link });
    }
    if (sendEmail && !lock.data.emailed_at) {
      const res = await new Resend(c.mailKey).emails.send(
        {
          from: c.from,
          to: o.email,
          subject: "Book your " + o.name,
          text:
            "Thanks for your payment. Choose a time for your " +
            (o.offer === "call"
              ? "Founder Call"
              : "first Founder Sprint call") +
            ": " +
            link +
            (o.offer === "sprint"
              ? "\nWe’ll arrange each follow-up together after the previous call."
              : "") +
            "\nIf you already booked, you’re all set. Questions? human@ainativeclub.com",
        },
        { idempotencyKey: "anc-" + o.id },
      );
      if (res.error) throw Error("Delivery pending");
      await save({ emailed_at: new Date().toISOString() });
    }
    return reply({ link, order: o.id, offer: o.name, revenue: o.amount / 100 });
  } finally {
    await save({ lease: null, locked_until: new Date(0).toISOString() });
  }
}
export async function POST(
  req: Request,
  { params }: { params: Promise<{ action: string }> },
) {
  try {
    const c = config();
    if (!c || process.env.VERCEL_ENV !== "production") return unavailable();
    const stripe = new Stripe(c.key, {
      httpClient: Stripe.createFetchHttpClient(),
      timeout: 6000,
      maxNetworkRetries: 0,
    });
    const { action } = await params;
    if (action === "stripe") {
      let e: Stripe.Event;
      try {
        e = stripe.webhooks.constructEvent(
          await req.text(),
          req.headers.get("stripe-signature") || "",
          c.secret,
        );
      } catch {
        return reply({}, 400);
      }
      if (!e.livemode) return reply({}, 400);
      if (
        e.type === "charge.refunded" &&
        e.data.object.refunded &&
        typeof e.data.object.payment_intent === "string"
      ) {
        const { error } = await c.db
          .from("founder_orders")
          .update({ refunded: true })
          .eq("payment", e.data.object.payment_intent);
        if (error) throw error;
      }
      if (
        (e.type === "checkout.session.completed" ||
          e.type === "checkout.session.async_payment_succeeded") &&
        e.data.object.metadata?.product === "anc-v1" &&
        e.data.object.payment_status === "paid"
      ) {
        const result = await fulfill(c, stripe, e.data.object, true);
        if (result.status === 503) return unavailable();
      }
      return reply({ received: true });
    }
    if (
      req.headers.get("origin") !== origin ||
      !req.headers.get("content-type")?.startsWith("application/json")
    )
      return reply({}, 403);
    const body = await req.json();
    if (action === "return") {
      if (
        !/^cs_live_[a-zA-Z0-9]{10,200}$/.test(body.id) ||
        !/^\w[\w-]{35}$/.test(body.ref)
      )
        return reply({}, 400);
      const session = await stripe.checkout.sessions.retrieve(body.id);
      if (session.client_reference_id !== digest(body.ref))
        return reply({}, 403);
      return await fulfill(c, stripe, session);
    }
    if (action !== "checkout" || !(await ready(c))) return unavailable();
    const offer: unknown = body.offer;
    if (
      (offer !== "call" && offer !== "sprint") ||
      typeof body.ref !== "string" ||
      !/^\w[\w-]{35}$/.test(body.ref)
    )
      return reply({}, 400);
    if (!(await hasOpening(c.token, c.event))) return unavailable();
    const item = offers[offer];
    const ref = digest(body.ref);
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        adaptive_pricing: { enabled: false },
        allowed_payment_method_types: ["card"],
        client_reference_id: ref,
        metadata: { product: "anc-v1", offer },
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "usd",
              unit_amount: item.amount,
              product_data: {
                name: item.name,
                description:
                  offer === "call"
                    ? "One 60-minute call"
                    : "Three 60-minute calls, scheduled one at a time",
              },
            },
          },
        ],
        success_url: origin + "/#paid={CHECKOUT_SESSION_ID}",
        cancel_url: origin + "/#sessions",
      },
      { idempotencyKey: "anc-" + ref },
    );
    if (!session.url?.startsWith("https://checkout.stripe.com/"))
      return unavailable();
    return reply({ url: session.url });
  } catch {
    return unavailable();
  }
}
