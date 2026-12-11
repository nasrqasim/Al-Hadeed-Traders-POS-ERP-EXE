import "@/app/globals.css";
import { ReactNode } from "react";
import { Metadata, Viewport } from "next";
import { AuthProvider } from "@/components/providers/SessionProvider";
import { OfflineSyncProvider } from "@/components/providers/OfflineSyncProvider";
import { ServiceWorkerRegister } from "@/components/pwa/ServiceWorkerRegister";
import { RoutePrefetcher } from "@/components/pwa/RoutePrefetcher";

export const metadata: Metadata = {
  title: "Al Hadeed Traders - Oil Shop ERP",
  description: "Oil Shop Management Software & ERP - Full Offline-First Business Management System with Cloud Sync",
  manifest: "/manifest.webmanifest",
  applicationName: "Al Hadeed Traders",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Al Hadeed",
  },
  icons: {
    icon: [
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#881337",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="manifest" href="/manifest.webmanifest" />
        <meta name="application-name" content="Al Hadeed Traders" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="Al Hadeed" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="theme-color" content="#881337" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
      </head>
      <body>
        <ServiceWorkerRegister />
        <RoutePrefetcher />
        <AuthProvider>
          <OfflineSyncProvider>
            {children}
          </OfflineSyncProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
