(() => {
  "use strict";
  const form = document.querySelector("[data-donate-form]");
  const mount = document.querySelector("#donate-checkout");
  const status = document.querySelector("[data-donate-status]");
  const submit = form.querySelector('button[type="submit"]');
  let checkout, stripeScript, generation = 0;
  const notice = (message) => { status.textContent = message; };
  const allowed = () => {
    try {
      const entry = document.cookie.split("; ").find(x => x.startsWith("stc_privacy_preferences="));
      const choice = JSON.parse(decodeURIComponent(entry?.slice(entry.indexOf("=") + 1) || "null"));
      return choice?.version === 1 && choice.payments === true;
    } catch { return false; }
  };
  const request = async (data) => {
    const response = await fetch("/api/donate-checkout", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data), signal: AbortSignal.timeout(12000)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Embedded checkout is unavailable. Please try again.");
    return result;
  };
  function loadStripe() {
    if (typeof window.Stripe === "function") return Promise.resolve();
    if (!stripeScript) stripeScript = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://js.stripe.com/endive/stripe.js";
      script.async = true;
      const timer = setTimeout(fail, 15000);
      function fail() {
        clearTimeout(timer);
        script.remove();
        reject(new Error("Stripe could not load. Please try again."));
      }
      script.onload = () => { clearTimeout(timer); resolve(); };
      script.onerror = fail;
      document.head.append(script);
    }).catch(error => { stripeScript = null; throw error; });
    return stripeScript;
  }
  document.addEventListener("stc:privacy-choice", () => {
    if (allowed()) return;
    const active = Boolean(checkout || stripeScript);
    generation++;
    checkout?.destroy();
    checkout = null;
    mount.hidden = true;
    submit.disabled = false;
    if (active) location.reload();
  });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (submit.disabled || checkout) return;
    if (!allowed()) {
      notice("Allow Payments & fraud prevention in Cookie preferences to open the form here.");
      return;
    }
    const amount = Math.round(form.elements.amount.valueAsNumber * 100);
    const attempt = ++generation;
    submit.disabled = true;
    notice("Opening Stripe checkout…");
    try {
      const data = await request({ amount });
      if (attempt !== generation || !allowed()) return;
      await loadStripe();
      if (attempt !== generation || !allowed()) return;
      const stripe = window.Stripe(data.publishableKey);
      const instance = await stripe.createEmbeddedCheckoutPage({ fetchClientSecret: async () => data.clientSecret });
      if (attempt !== generation || !allowed()) { instance.destroy(); return; }
      checkout = instance;
      mount.hidden = false;
      checkout.mount("#donate-checkout");
      notice("Stripe checkout is ready below.");
    } catch (error) {
      if (attempt !== generation) return;
      checkout?.destroy();
      checkout = null;
      mount.hidden = true;
      submit.disabled = false;
      notice(error.message || "Checkout could not open. Please try again.");
    }
  });
  const url = new URL(location.href);
  const sessionId = url.searchParams.get("session_id");
  if (sessionId) {
    url.searchParams.delete("session_id");
    history.replaceState(null, "", url);
    notice("Checking your test donation…");
    request({ sessionId }).then(result => {
      if (result.paid) { location.replace("/donate/thank-you/"); return; }
      notice(result.pending ? "Your test payment is still processing." : "Your test payment was not completed.");
    }).catch(() => notice("We could not confirm your test payment. Please do not pay again if you already submitted it."));
  }
})();
