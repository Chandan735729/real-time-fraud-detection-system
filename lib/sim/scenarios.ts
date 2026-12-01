// Client-safe scenario catalogue (no Node imports).
export type Scenario = "mixed" | "legit" | "card_testing" | "account_takeover" | "impossible_travel" | "high_value_new_card";

export const SCENARIOS: { id: Scenario; label: string; blurb: string }[] = [
  { id: "mixed", label: "Realistic mix", blurb: "≈95% genuine shoppers with a trickle of every fraud type" },
  { id: "legit", label: "Genuine shoppers only", blurb: "Baseline traffic - nothing should be blocked" },
  { id: "card_testing", label: "Card-testing attack", blurb: "Bot validates a stolen card with a burst of tiny charges" },
  { id: "account_takeover", label: "Account takeover", blurb: "Known card, new device, foreign IP, large cash-out purchase" },
  { id: "impossible_travel", label: "Impossible travel", blurb: "Same card used in two far-apart cities minutes apart" },
  { id: "high_value_new_card", label: "High-value new card", blurb: "Never-seen card, very large gift-card / electronics order" },
];
