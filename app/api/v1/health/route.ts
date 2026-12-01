import { getModel } from "@/lib/model/gbdt";
import { getStore } from "@/lib/store";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  const m = getModel().meta;
  return json({ status: "ok", model_version: m.version, trees: m.trees.length, features: m.features.length, store: getStore().kind, time: new Date().toISOString() });
}
