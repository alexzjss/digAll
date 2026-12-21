import "./globals.css";
import type { Metadata, Viewport } from "next";
import ServiceWorker from "@/components/ServiceWorker";
import BottomNav from "@/components/BottomNav";
import SocialConsent from "@/components/SocialConsent";

export const metadata: Metadata = {
  title: "digAll",
  description: "Notícias, papers, vídeos e livros: um digest diário em formato de feed, que aprende com você.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "digAll", statusBarStyle: "black-translucent" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0b0b0a",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <head>
        <link rel="preload" href="/fonts/archivo-latin.woff2" as="font" type="font/woff2" crossOrigin="" />
      </head>
      <body>
        {children}
        <BottomNav />
        <SocialConsent />
        <ServiceWorker />
      </body>
    </html>
  );
}
