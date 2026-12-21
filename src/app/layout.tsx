import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://immunogate.vercel.app"),
  title: "ImmunoGate — Database-Layer RAG Access Control & Governance for MongoDB Atlas",
  description:
    "Open-source database-layer RAG access control & governance for MongoDB Atlas: deterministic $vectorSearch RBAC pre-filtering, ~9ms semantic attack cache, pluggable Prompt Guard 2 / LLM Gate 3 judges & native $graphLookup threat lineage.",
  openGraph: {
    title: "ImmunoGate — Database-Layer RAG Access Control & Governance for MongoDB Atlas",
    description:
      "Enforce RAG access control at the MongoDB Atlas database layer, not the system prompt. Try the live 4-workspace Operator Console.",
    url: "https://immunogate.vercel.app",
    siteName: "ImmunoGate",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "ImmunoGate — Database-Layer RAG Access Control & Governance for MongoDB Atlas",
    description:
      "5-line TypeScript middleware, CLI & Developer Studio for MongoDB Atlas RAG apps. `npm install immunogate`.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="bg-[var(--background)] text-[var(--foreground)] antialiased min-h-screen flex flex-col">
        {children}
      </body>
    </html>
  );
}
