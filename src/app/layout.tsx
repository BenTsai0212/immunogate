import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://immunogate.vercel.app"),
  title: "ImmunoGate — Self-Healing 3-Gate AI Security for MongoDB Atlas",
  description:
    "Open-source 3-gate AI security layer for MongoDB Atlas RAG & AI apps: RBAC $vectorSearch Pre-Filter, Semantic Immune Memory, Voyage Rerank & Native TTL Airlock.",
  openGraph: {
    title: "ImmunoGate — Self-Healing 3-Gate AI Security for MongoDB Atlas",
    description:
      "Stop RBAC leaks, prompt injections & cache poisoning using the MongoDB Atlas cluster you already run. Try the live Starship Defense Playground.",
    url: "https://immunogate.vercel.app",
    siteName: "ImmunoGate",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "ImmunoGate — Self-Healing 3-Gate AI Security for MongoDB Atlas",
    description:
      "5-line TypeScript middleware, CLI & Red-Team Studio for MongoDB Atlas RAG apps. `npm install immunogate`.",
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
