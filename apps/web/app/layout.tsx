import "./globals.css";
import "@fontsource-variable/fraunces/wght.css";
import "@fontsource-variable/inter/wght.css";
import type { Metadata, Viewport } from "next";
import ServiceWorker from "@/components/ServiceWorker";
import BottomNav from "@/components/BottomNav";
import SocialConsent from "@/components/SocialConsent";

export const metadata: Metadata = {
  title: "digAll",
  description: "Feed infinito Para você e histórias diárias de notícias, papers, vídeos e livros — aprende com suas reações.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "digAll", statusBarStyle: "black-translucent" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#000000",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>
        {children}
        <BottomNav />
        <SocialConsent />
        <ServiceWorker />
      </body>
    </html>
  );
}
