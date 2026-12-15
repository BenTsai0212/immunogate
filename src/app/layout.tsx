import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "VibeShield — Starship X-Ray AI Security Grid (MongoDB Atlas + Voyage AI)",
  description:
    "Drop-in MongoDB Atlas + Voyage AI security layer for Vibe-Coded RAG apps: RBAC Pre-Filter, Vector Immune Cache, Voyage Rerank & TTL Anti-Poisoning Quarantine.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-Hant">
      <body className="bg-[var(--background)] text-[var(--foreground)] antialiased min-h-screen flex flex-col">
        {children}
      </body>
    </html>
  );
}
