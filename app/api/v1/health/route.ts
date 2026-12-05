import { getModel } from "@/lib/model/gbdt";
import { getStore } from "@/lib/store";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Liveness + readiness: model loaded, store reachable (scoring still works in degraded mode if not). */
export async function GET() {
  const m = getModel().meta;
  const store = getStore();
  const t0 = Date.now();
  let storeOk = true;
  try {
    await store.getMeta("health");
  } catch {
    storeOk = false;
  }
  return json(
    {
      status: storeOk ? "ok" : "degraded",
      model_version: m.version,
      trees: m.trees.length,
      features: m.features.length,
      store: store.kind,
      store_ok: storeOk,
      store_ms: Date.now() - t0,
      time: new Date().toISOString(),
    },
    storeOk ? 200 : 503,
  );
}
