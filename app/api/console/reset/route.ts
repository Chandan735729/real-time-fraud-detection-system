import { apiError, json, sameOrigin } from "@/lib/http";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return apiError(403, "forbidden", "Cross-origin request blocked");
  await getStore().reset();
  return json({ ok: true });
}
