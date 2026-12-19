import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "./globals.css";

export const metadata: Metadata = {
  title: "Router — one chat, every model",
  description:
    "Open-source multi-model AI chat router for Claude, GPT-6 Astra & Sol, Gemini 4, DeepSeek V4, Kimi, Grok and Mistral using your own .env API keys.",
};

export const viewport: Viewport = {
  themeColor: "#0c0d10",
  width: "device-width",
  initialScale: 1,
};

/** Applies the stored theme before first paint so there is no light flash. */
const themeScript = `
(function () {
  try {
    var stored = localStorage.getItem("router.v1.theme");
    document.documentElement.dataset.theme = stored === "light" ? "light" : "dark";
  } catch (e) {
    document.documentElement.dataset.theme = "dark";
  }
})();
`;

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // Minted per request by middleware; the theme script runs under it so the
  // page needs no 'unsafe-inline' in script-src.
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="h-full bg-surface-0 text-ink">{children}</body>
    </html>
  );
}
