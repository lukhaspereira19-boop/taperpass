import type { Metadata, Viewport } from "next";
import { Inter, Oswald, Rye } from "next/font/google";
import { RegisterSW } from "@/components/pwa/register-sw";
import "./globals.css";

const sans = Inter({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const display = Rye({ subsets: ["latin"], weight: "400", variable: "--font-display", display: "swap" });
const condensed = Oswald({ subsets: ["latin"], weight: ["500", "700"], variable: "--font-condensed", display: "swap" });

export const metadata: Metadata = {
  title: { default: "TaperPass · Agendamento e assinatura para barbearias", template: "%s · TaperPass" },
  description: "Agende seu corte e assine o clube da sua barbearia.",
  applicationName: "TaperPass",
  appleWebApp: { capable: true, title: "TaperPass", statusBarStyle: "black-translucent" },
  icons: {
    icon: [{ url: "/favicon.ico", sizes: "any" }, { url: "/icons/icon-192.png", type: "image/png", sizes: "192x192" }],
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#121212" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${sans.variable} ${display.variable} ${condensed.variable}`}>
      <body className="font-sans">
        {children}
        <RegisterSW />
      </body>
    </html>
  );
}
