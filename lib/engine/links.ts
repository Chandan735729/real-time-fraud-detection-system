// Cross-card entity linking: which OTHER cards used the same device, IP address or e-mail recently.
// One device / IP trying many cards is the signature of card-testing bots, fraud rings and account farms,
// and is invisible to a single card's own history.

import type { NormTxn } from "@/lib/types";

export const LINK_WINDOW_SEC = 24 * 3600;
const CAP = 60;

export type LinkKind = "device" | "ip" | "email";
export type LinkDoc = { cards: [string, number][] }; // [cardId, last seen ts]
export type LinkCounts = Partial<Record<LinkKind, number>>;

export function linkKeys(txn: NormTxn): { kind: LinkKind; key: string; label: string }[] {
  const out: { kind: LinkKind; key: string; label: string }[] = [];
  if (txn.deviceId) out.push({ kind: "device", key: `lnk:device:${txn.deviceId}`, label: txn.deviceId });
  if (txn.ip) out.push({ kind: "ip", key: `lnk:ip:${txn.ip}`, label: txn.ip });
  if (txn.email) out.push({ kind: "email", key: `lnk:email:${txn.email.toLowerCase()}`, label: txn.email.toLowerCase() });
  return out;
}

/** distinct OTHER cards seen with this entity inside the window */
export function otherCards(doc: LinkDoc | null, cardId: string, now: number): number {
  if (!doc) return 0;
  return doc.cards.filter(([c, ts]) => c !== cardId && ts > now - LINK_WINDOW_SEC && ts <= now + 60).length;
}

export function addCard(doc: LinkDoc | null, cardId: string, now: number): LinkDoc {
  const cards = (doc?.cards ?? []).filter(([c, ts]) => c !== cardId && ts > now - LINK_WINDOW_SEC);
  cards.push([cardId, now]);
  return { cards: cards.slice(-CAP) };
}
