import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ImmunoGate — Self-Healing 3-Gate AI Security for MongoDB Atlas",
  description:
    "Drop-in 3-gate AI security layer for MongoDB Atlas RAG & AI apps: RBAC $vectorSearch Pre-Filter, Semantic Immune Memory, Voyage Rerank & Native TTL Airlock.",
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
