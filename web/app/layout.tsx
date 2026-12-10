import type { Metadata, Viewport } from "next";
import "./globals.css";
import BottomNav from "@/components/BottomNav";
import ServiceWorker from "@/components/ServiceWorker";

export const metadata: Metadata = {
  title: "RailEase: local train crowd predictor",
  description: "How packed is your next Mumbai local? Crowd levels for every train and coach, kept fresh by commuters.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/icon-192.png" },
  appleWebApp: { capable: true, title: "RailEase", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#17171a",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-dvh font-sans antialiased" suppressHydrationWarning>
        <div className="mx-auto max-w-xl pb-24">{children}</div>
        <BottomNav />
        <ServiceWorker />
      </body>
    </html>
  );
}
