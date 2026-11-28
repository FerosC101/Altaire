import type { Metadata } from "next";
import { Inter, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import "./globals.css";

/* "Geometric lab": Space Grotesk headings, Inter text, JetBrains Mono for numbers. */
const display = Space_Grotesk({
  subsets: ["latin"], weight: ["500", "600", "700"],
  variable: "--font-display", display: "swap",
});
const sans = Inter({
  subsets: ["latin"], weight: ["400", "500", "600", "700"],
  variable: "--font-inter", display: "swap",
});
const mono = JetBrains_Mono({
  subsets: ["latin"], weight: ["400", "500", "700"],
  variable: "--font-jetbrains", display: "swap",
});

export const metadata: Metadata = {
  title: "ALTAIR — Autonomous ML Research",
  description:
    "ALTAIR: Autonomous Learning, Testing, and Adaptive Intelligence with Reflection. A self-reflective " +
    "multi-agent framework for autonomous machine-learning algorithm selection and adversarial model validation.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth" className={`${display.variable} ${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
