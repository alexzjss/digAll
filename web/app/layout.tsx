import "./globals.css";
import type { Metadata, Viewport } from "next";
import ServiceWorker from "@/components/ServiceWorker";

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
  themeColor: "#0a0a0d",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
