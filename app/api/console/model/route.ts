import metrics from "@/model/metrics.json";
import engine from "@/model/engine_calibration.json";
import { getModel } from "@/lib/model/gbdt";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  const m = getModel().meta;
  return json({
    metrics,
    engine,
    model: { version: m.version, strategy: m.strategy, trees: m.trees.length, features: m.features, thresholds: m.thresholds },
  });
}
