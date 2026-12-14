import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { PowerKeys } from "@/components/power-keys";
import { ServiceWorkerRegister } from "@/components/service-worker-register";
import { ThemeProvider } from "@/components/theme-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "GeeksJA Hub", template: "%s, GeeksJA Hub" },
  description: "A quiet place for GeeksJA members and clients to follow software projects.",
  applicationName: "GeeksJA Project Hub",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icons/icon-192.png", apple: "/icons/icon-192.png" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#14142B" },
    { media: "(prefers-color-scheme: dark)", color: "#0B0D12" },
  ],
  colorScheme: "light dark",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen antialiased">
        <ThemeProvider>
          <a
            href="#content"
            className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-50 focus:rounded-full focus:bg-card focus:px-4 focus:py-2 focus:text-foreground"
          >
            Skip to content
          </a>
          <AppShell>{children}</AppShell>
          <PowerKeys />
          <ServiceWorkerRegister />
        </ThemeProvider>
      </body>
    </html>
  );
}
