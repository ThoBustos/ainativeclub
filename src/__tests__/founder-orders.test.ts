import { expect, it, vi, afterEach } from "vitest";
import Stripe from "stripe";
import { digest, paidOrder, origin } from "../lib/founder-orders";
import { GET, POST } from "../app/api/founders/[action]/route";

const ref = "717c2772-401d-404d-920b-1b3fed0d69fe";
const order = {
  id: "cs_live_111111111111",
  client_reference_id: digest(ref),
  status: "complete",
  mode: "payment",
  payment_status: "paid",
  currency: "usd",
  amount_total: 20000,
  metadata: { product: "anc-v1", offer: "call" },
  livemode: true,
  customer_details: { email: "buyer@example.com" },
  payment_intent: "pi_example",
} as unknown as Stripe.Checkout.Session;
const request = (action: string, body: object, extra = {}) =>
  POST(
    new Request(origin + "/api/founders/" + action, {
      method: "POST",
      headers: { origin, "content-type": "application/json", ...extra },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ action }) },
  );
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("separates live orders from unpaid, wrong amount, unrelated and test sessions", () => {
  for (const patch of [
    { currency: "eur" },
    { amount_total: 50000 },
    { livemode: false },
    { payment_status: "unpaid" },
    { metadata: {} },
    { mode: "subscription" },
    { status: "open" },
  ]) {
    expect(
      paidOrder(
        { ...order, ...patch } as unknown as Stripe.Checkout.Session,
        true,
      ),
    ).toBeNull();
  }
  expect(paidOrder(order, true)?.amount).toBe(20000);
  expect(
    paidOrder(
      {
        ...order,
        metadata: { ...order.metadata, offer: "sprint" },
        amount_total: 50000,
      },
      true,
    )?.amount,
  ).toBe(50000);
});
it("defaults to email and refuses payment without configuration", async () => {
  vi.stubEnv("ANC_STRIPE_KEY", "");
  expect(await (await GET()).json()).toEqual({ enabled: false });
  expect((await request("checkout", { ref, offer: "call" })).status).toBe(503);
});
function setup() {
  for (const [k, v] of Object.entries({
    VERCEL_ENV: "production",
    ANC_CHECKOUT: "on",
    ANC_STRIPE_KEY: "rk_live_fixture",
    ANC_STRIPE_WEBHOOK_SECRET: "whsec_fixture",
    ANC_CALENDLY_TOKEN: "fixture",
    ANC_EVENT_ID: ref,
    ANC_FROM: "human@ainativeclub.com",
    RESEND_API_KEY: "fixture",
    NEXT_PUBLIC_SUPABASE_URL: "https://db.example.com",
    SUPABASE_SERVICE_ROLE_KEY: "fixture",
  }))
    vi.stubEnv(k, v);
}
it("rejects unsigned events and requests from other origins", async () => {
  setup();
  expect((await request("stripe", {})).status).toBe(400);
  expect(
    (await request("checkout", {}, { origin: "https://example.com" })).status,
  ).toBe(403);
});
it("serializes simultaneous paid webhook deliveries and reuses one calendar and email", async () => {
  setup();
  const event = {
    type: "checkout.session.completed",
    livemode: true,
    data: { object: order },
  };
  const signature = Stripe.webhooks.generateTestHeaderString({
    payload: JSON.stringify(event),
    secret: "whsec_fixture",
  });
  const webhook = () =>
    request("stripe", event, { "stripe-signature": signature });
  const state = { locked_until: new Date(0).toISOString() };
  let links = 0,
    emails = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: RequestInfo | URL, init: RequestInit) => {
      const path = String(url);
      if (path.startsWith("https://api.stripe.com/"))
        return Response.json({
          status: "succeeded",
          latest_charge: { refunded: false, disputed: false },
        });
      if (path.startsWith("https://db.example.com/")) {
        if (init.method === "POST") return Response.json([]);
        if (
          path.includes("locked_until=lte") &&
          Date.parse(state.locked_until) > Date.now()
        )
          return Response.json(null);
        Object.assign(state, JSON.parse(String(init.body)));
        return Response.json(state);
      }
      if (path === "https://api.calendly.com/scheduling_links") {
        links++;
        return Response.json({
          resource: { booking_url: "https://calendly.com/fixture" },
        });
      }
      if (path.startsWith("https://api.resend.com/")) {
        emails++;
        return Response.json({ id: "fixture" });
      }
      throw Error("Unexpected request");
    }),
  );
  const results = await Promise.all([webhook(), webhook()]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 503]);
  expect((await webhook()).status).toBe(200);
  expect([links, emails]).toEqual([1, 1]);
});
it("does not create a checkout if Calendly has no open slots", async () => {
  setup();
  const mocked = vi.fn(async (url: RequestInfo | URL) => {
    if (String(url).startsWith("https://db.example.com/"))
      return new Response(null);
    return Response.json({ collection: [] });
  });
  vi.stubGlobal("fetch", mocked);
  expect((await request("checkout", { ref, offer: "sprint" })).status).toBe(
    503,
  );
  expect(
    mocked.mock.calls.some(([url]) =>
      String(url).startsWith("https://api.calendly.com/"),
    ),
  ).toBe(true);
  expect(
    mocked.mock.calls.some(([url]) =>
      String(url).startsWith("https://api.stripe.com/"),
    ),
  ).toBe(false);
});
it("creates only a server-priced Sprint and rejects mismatched return references", async () => {
  setup();
  let params = new URLSearchParams();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: RequestInfo | URL, init: RequestInit) => {
      const path = String(url);
      if (path.startsWith("https://db.example.com/")) return new Response(null);
      if (path.startsWith("https://api.calendly.com/"))
        return Response.json({
          collection: [{ status: "available", invitees_remaining: 1 }],
        });
      if (path.endsWith("/checkout/sessions")) {
        params = new URLSearchParams(String(init.body));
        return Response.json({ url: "https://checkout.stripe.com/fixture" });
      }
      return Response.json(order);
    }),
  );
  expect(
    (await request("checkout", { ref, offer: "sprint", amount: 1 })).status,
  ).toBe(200);
  expect(params.get("line_items[0][price_data][unit_amount]")).toBe("50000");
  expect(params.get("client_reference_id")).toBe(digest(ref));
  expect(
    (await request("return", { id: order.id, ref: "a".repeat(36) })).status,
  ).toBe(403);
});
