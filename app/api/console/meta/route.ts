import { DEMO_API_KEY, DEMO_WEBHOOK_SECRET, json, usingDemoKey } from "@/lib/http";
import { getModel } from "@/lib/model/gbdt";
import { getStore } from "@/lib/store";
import { SESSION_COOKIE, consoleAuthEnabled, readCookie, verifySession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "localhost:3000";
  const proto = req.headers.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const demoKey = usingDemoKey();
  const rzpDemo = !process.env.RAZORPAY_WEBHOOK_SECRET;
  const stripeDemo = !process.env.STRIPE_WEBHOOK_SECRET;
  const user = consoleAuthEnabled() ? await verifySession(readCookie(req.headers.get("cookie"), SESSION_COOKIE)) : null;
  return json({
    consoleAuth: consoleAuthEnabled(),
    user,
    baseUrl: `${proto}://${host}`,
    store: getStore().kind,
    model: getModel().meta.version,
    demoMode: { apiKey: demoKey, razorpay: rzpDemo, stripe: stripeDemo },
    // only ever exposed while the deployment is still on the public demo credentials
    demoApiKey: demoKey ? DEMO_API_KEY : null,
    demoWebhookSecret: rzpDemo || stripeDemo ? DEMO_WEBHOOK_SECRET : null,
  });
}
