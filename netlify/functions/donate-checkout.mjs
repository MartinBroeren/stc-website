const origin = "https://redesign-homepage--melodic-squirrel-858033.netlify.app";
const stripeUrl = "https://api.stripe.com/v1/checkout/sessions";
const reply = (status, data, headers = {}) => Response.json(data, {
  status, headers: { "Cache-Control": "no-store", ...headers }
});

export default async function handler(request) {
  if (request.method !== "POST") return reply(405, { error: "Method not allowed." }, { Allow: "POST" });
  if (new URL(request.url).origin !== origin || request.headers.get("origin") !== origin)
    return reply(403, { error: "Invalid request origin." });
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return reply(415, { error: "Expected JSON." });

  const secret = process.env.STC_DONATE_STRIPE_TEST_SECRET_KEY;
  const publishableKey = process.env.STC_DONATE_STRIPE_TEST_PUBLISHABLE_KEY;
  if (!/^(sk|rk)_test_/.test(secret || "") || !/^pk_test_/.test(publishableKey || ""))
    return reply(503, { error: "Embedded checkout is not yet available in this preview." });

  let input;
  try {
    const raw = await request.text();
    if (raw.length > 512) return reply(413, { error: "Request too large." });
    input = JSON.parse(raw);
  } catch {
    return reply(400, { error: "Invalid request." });
  }
  const headers = { Authorization: "Bearer " + secret, "Stripe-Version": "2026-12-16.endive" };
  try {
    if (input?.sessionId !== undefined) {
      if (typeof input.sessionId !== "string" || !/^cs_test_[a-zA-Z0-9]{1,200}$/.test(input.sessionId))
        return reply(400, { error: "Invalid checkout reference." });
      const response = await fetch(stripeUrl + "/" + input.sessionId, { headers, signal: AbortSignal.timeout(8000) });
      if (!response.ok) return reply(502, { error: "We could not confirm the checkout status." });
      const session = await response.json();
      if (session.livemode !== false || session.metadata?.source !== "stc_embedded_donation")
        return reply(404, { error: "Checkout not found." });
      return reply(200, { paid: session.status === "complete" && session.payment_status === "paid", pending: session.status === "complete" && session.payment_status === "unpaid" });
    }

    const cents = input?.amount;
    if (!Number.isInteger(cents) || cents < 100 || cents > 50000)
      return reply(400, { error: "Enter an amount between €1 and €500." });
    const body = new URLSearchParams({
      mode: "payment",
      ui_mode: "embedded_page",
      submit_type: "donate",
      redirect_on_completion: "always",
      return_url: origin + "/donate/?session_id={CHECKOUT_SESSION_ID}",
      "line_items[0][price_data][currency]": "eur",
      "line_items[0][price_data][product_data][name]": "Support Sonic Tonic Collective",
      "line_items[0][price_data][unit_amount]": String(cents),
      "line_items[0][quantity]": "1",
      "metadata[source]": "stc_embedded_donation"
    });
    const response = await fetch(stripeUrl, { method: "POST", headers, body, signal: AbortSignal.timeout(8000) });
    if (!response.ok) return reply(502, { error: "Stripe checkout could not start. Please try again." });
    const session = await response.json();
    if (session.livemode !== false || !session.client_secret)
      return reply(502, { error: "Stripe did not return a test checkout." });
    return reply(200, { clientSecret: session.client_secret, publishableKey });
  } catch {
    return reply(502, { error: "Stripe is unavailable. Please try again later." });
  }
}

export const config = {
  path: "/api/donate-checkout",
  rateLimit: { windowLimit: 15, windowSize: 60, aggregateBy: ["ip", "domain"] }
};
