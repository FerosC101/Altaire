import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ALTAIR — Autonomous ML Research",
  description:
    "ALTAIR: Autonomous Learning, Testing, and Adaptive Intelligence with Reflection. A self-reflective " +
    "multi-agent framework for autonomous machine-learning algorithm selection and adversarial model validation.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
