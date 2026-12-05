// Verifies the Upstash adapter end-to-end against a local in-process mock of Upstash's REST /pipeline API.
// (A real Upstash instance is exercised by setting UPSTASH_REDIS_REST_URL/TOKEN; this proves the protocol usage.)
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { UpstashStore } from "../lib/store/upstash";
import { scoreTransaction } from "../lib/engine/score";
import { normalizeApiInput } from "../lib/adapters/generic";
import { resolveCase } from "../lib/engine/cases";

const kv = new Map<string, string>();
const lists = new Map<string, string[]>();
const TOKEN = "test-token";
let calls = 0;

function run(cmd: (string | number)[]): unknown {
  const [op, ...a] = cmd.map((x) => (typeof x === "number" ? x : String(x)));
  const k = String(a[0]);
  switch (String(op).toUpperCase()) {
    case "GET": return kv.get(k) ?? null;
    case "SET": kv.set(k, String(a[1])); return "OK";
    case "INCRBY": { const v = Number(kv.get(k) ?? 0) + Number(a[1]); kv.set(k, String(v)); return v; }
    case "EXPIRE": return 1;
    case "EXISTS": return kv.has(k) ? 1 : 0;
    case "LPUSH": { const l = lists.get(k) ?? []; l.unshift(String(a[1])); lists.set(k, l); return l.length; }
    case "LTRIM": { const l = lists.get(k) ?? []; lists.set(k, l.slice(Number(a[1]), Number(a[2]) + 1)); return "OK"; }
    case "LRANGE": { const l = lists.get(k) ?? []; return l.slice(Number(a[1]), Number(a[2]) + 1); }
    case "MGET": return a.map((x) => kv.get(String(x)) ?? null);
    case "SCAN": return ["0", [...kv.keys(), ...lists.keys()].filter((x) => x.startsWith("fs:"))];
    case "DEL": { let n = 0; for (const x of a) { n += Number(kv.delete(String(x))) + Number(lists.delete(String(x))); } return n; }
    default: throw new Error(`unsupported ${op}`);
  }
}

(async () => {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      calls++;
      if (req.headers.authorization !== `Bearer ${TOKEN}` || req.url !== "/pipeline") { res.writeHead(401).end("{}"); return; }
      const out = (JSON.parse(body) as (string | number)[][]).map((c) => { try { return { result: run(c) }; } catch (e) { return { error: (e as Error).message }; } });
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(out));
    });
  });
  await new Promise<void>((r) => server.listen(0, r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  let fail = 0;
  const ok = (n: string, c: boolean) => { console.log(`${c ? "PASS" : "FAIL"}  ${n}`); if (!c) fail++; };

  const store = new UpstashStore(url, TOKEN);
  const mk = (id: string, amount: number, offs: number) => {
    const r = normalizeApiInput({ transaction_id: id, amount, card: { id: "card_up", network: "visa", type: "credit" }, customer: { email: "a@gmail.com" }, timestamp: new Date(Date.now() + offs * 1000).toISOString() });
    if (!r.ok) throw new Error(JSON.stringify(r));
    return r.txn;
  };

  const a = await scoreTransaction(mk("u1", 20, -300), store, { idempotencyKey: "k1" });
  await scoreTransaction(mk("u2", 25, -200), store);
  const prof = await store.getProfile("card_up");
  ok("profile persisted & updated across calls", prof?.n === 2);
  ok("records listed newest-first", (await store.listRecords(10)).map((r) => r.id).join() === "u2,u1");
  const replay = await scoreTransaction(mk("u1", 20, -300), store, { idempotencyKey: "k1" });
  ok("idempotency survives via store", replay.replayed && replay.record.id === a.record.id);
  ok("policy default created & persisted", (await store.getPolicy()).version === 1 && kv.has("fs:policy"));
  const pol = await store.getPolicy(); pol.version = 2; await store.setPolicy(pol);
  ok("policy update persisted", (await store.getPolicy()).version === 2);
  const lab = await resolveCase(store, "u2", "confirm_fraud", "tester");
  ok("analyst label persisted", (await store.getRecord("u2"))?.label?.value === "fraud" && lab?.label?.value === "fraud");
  await store.setMeta("seeded", "1");
  ok("meta persisted", (await store.getMeta("seeded")) === "1");
  // a second store instance (= another serverless instance) sees the same state
  const other = new UpstashStore(url, TOKEN);
  ok("second instance sees shared state", (await other.getProfile("card_up"))?.n === 2 && (await other.listRecords(5)).length === 2);
  await store.setJsonMany([["lnk:device:d1", { cards: [["c1", 1]] }]], 60);
  const [doc, missing] = await other.getJsonMany<{ cards: [string, number][] }>(["lnk:device:d1", "lnk:device:none"]);
  ok("link index round-trips across instances", doc?.cards[0][0] === "c1" && missing === null);
  ok("quota counter increments atomically", (await store.incr("sim:d", 5, 60)) === 5 && (await other.incr("sim:d", 7, 60)) === 12);
  await store.reset();
  ok("reset clears namespace", (await other.listRecords(5)).length === 0 && (await other.getProfile("card_up")) === null);
  ok("bad token rejected", await new UpstashStore(url, "nope").getMeta("x").then(() => false, () => true));
  console.log(`${calls} REST calls; ${fail ? fail + " FAILED" : "all passed"}`);
  server.close();
  process.exit(fail ? 1 : 0);
})();
