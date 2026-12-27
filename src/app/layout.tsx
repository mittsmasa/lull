import type { Metadata, Viewport } from "next";
import { AppSplash } from "@/app/_components/app-splash";
import "./globals.css";
import { SPLASH_GATE_SCRIPT } from "@/app/_components/splash-gate";
import { SerwistProvider } from "@/components/register-sw";
import { Toaster } from "@/components/ui/sonner";
import { fontVariables } from "@/lib/fonts";
import { css } from "@/styled-system/css";

export const metadata: Metadata = {
  applicationName: "Lull",
  title: {
    default: "Lull",
    template: "%s - Lull",
  },
  description: "発表会・リサイタルの招待・座席・当日体験を一つに繋ぐアプリ",
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Lull",
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#EFE6D6",
  colorScheme: "light",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // <head> のスクリプトが描画の前に data-splash を付けるので、html の属性の食い違いは許す
    <html
      lang="ja"
      className={fontVariables.join(" ")}
      suppressHydrationWarning
    >
      <head>
        <script
          // oxlint-disable-next-line react/no-danger -- 固定の文字列で、外から値を受け取らない
          dangerouslySetInnerHTML={{ __html: SPLASH_GATE_SCRIPT }}
        />
      </head>
      <body className={css({ fontFamily: "sans", antialiased: true })}>
        <SerwistProvider swUrl="/sw.js">
          {children}
          <Toaster />
          <AppSplash />
        </SerwistProvider>
      </body>
    </html>
  );
}
