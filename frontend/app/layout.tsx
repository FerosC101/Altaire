import type { Metadata } from "next";
import { IBM_Plex_Sans, Source_Serif_4, Space_Mono } from "next/font/google";
import "./globals.css";

const serif = Source_Serif_4({
  subsets: ["latin"], weight: ["400", "600"], style: ["normal", "italic"],
  variable: "--font-source-serif", display: "swap",
});
const sans = IBM_Plex_Sans({
  subsets: ["latin"], weight: ["400", "500", "600", "700"],
  variable: "--font-plex-sans", display: "swap",
});
const mono = Space_Mono({
  subsets: ["latin"], weight: ["400", "700"],
  variable: "--font-space-mono", display: "swap",
});

export const metadata: Metadata = {
  title: "ALTAIR — Autonomous ML Research",
  description:
    "ALTAIR: Autonomous Learning, Testing, and Adaptive Intelligence with Reflection. A self-reflective " +
    "multi-agent framework for autonomous machine-learning algorithm selection and adversarial model validation.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth" className={`${serif.variable} ${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
