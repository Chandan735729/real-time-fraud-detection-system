import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Shell } from "@/components/Shell";

export const metadata: Metadata = {
  title: "FraudShield - Real-time payment fraud detection",
  description: "Real-time fraud scoring API and review console: XGBoost + SMOTE study, velocity features, explainable decisions, Stripe/Razorpay webhooks.",
};
export const viewport: Viewport = { themeColor: "#0a0e16" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
