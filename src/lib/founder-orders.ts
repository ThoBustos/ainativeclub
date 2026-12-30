import type Stripe from "stripe";
import { createHash } from "node:crypto";

export const offers = {
  call: { name: "Founder Call", amount: 20000 },
  sprint: { name: "Founder Sprint", amount: 50000 },
} as const;
export const origin = "https://www.ainativeclub.com";
export const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");

export function paidOrder(s: Stripe.Checkout.Session, live: boolean) {
  const offer = s.metadata?.offer;
  if (
    (offer !== "call" && offer !== "sprint") ||
    s.metadata?.product !== "anc-v1" ||
    s.livemode !== live ||
    s.mode !== "payment" ||
    s.status !== "complete" ||
    s.payment_status !== "paid" ||
    s.currency !== "usd" ||
    s.amount_total !== offers[offer].amount ||
    typeof s.payment_intent !== "string" ||
    !s.customer_details?.email ||
    !s.id.startsWith(live ? "cs_live_" : "cs_test_")
  )
    return null;
  return {
    id: digest(s.id),
    payment: s.payment_intent,
    offer,
    email: s.customer_details.email,
    ...offers[offer],
  } as const;
}

export async function calendarLink(token: string, event: string) {
  const result = await fetch("https://api.calendly.com/scheduling_links", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      owner: "https://api.calendly.com/event_types/" + event,
      owner_type: "EventType",
      max_event_count: 1,
    }),
    signal: AbortSignal.timeout(7000),
  });
  if (!result.ok) throw Error("Scheduling unavailable");
  const url = new URL((await result.json()).resource.booking_url);
  if (url.origin !== "https://calendly.com" || url.username || url.password)
    throw Error("Invalid booking URL");
  return url.href;
}

// Calendly accepts at most seven days per availability query.
export async function hasOpening(token: string, event: string) {
  const start = Date.now() + 60000;
  const url = new URL("https://api.calendly.com/event_type_available_times");
  url.searchParams.set(
    "event_type",
    "https://api.calendly.com/event_types/" + event,
  );
  url.searchParams.set("start_time", new Date(start).toISOString());
  url.searchParams.set(
    "end_time",
    new Date(start + 7 * 86400000 - 1000).toISOString(),
  );
  const r = await fetch(url, {
    headers: { Authorization: "Bearer " + token },
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  return (
    r.ok &&
    (await r.json()).collection.some(
      (slot: { status: string; invitees_remaining: number }) =>
        slot.status === "available" && slot.invitees_remaining > 0,
    )
  );
}
