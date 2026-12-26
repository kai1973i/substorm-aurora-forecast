import type { Metadata, Viewport } from "next";
import PwaUpdateNotice from "@/components/PwaUpdateNotice";
import { outdoorBootScript } from "@/lib/outdoor-settings";
import "./globals.css";

const basePath = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, "");

export const metadata: Metadata = {
  title: "Substurm-Vorhersage · Polarlicht durch magnetische Rekonnexion",
  description:
    "Deterministische WINDMI-Vorhersage und probabilistisches Modell für Substurm-Onsets aus Solarwind-Daten.",
  applicationName: "Substurm-Vorhersage",
  icons: {
    icon: [
      { url: `${basePath}/icons/icon-32.png`, sizes: "32x32", type: "image/png" },
      { url: `${basePath}/icons/icon-192.png`, sizes: "192x192", type: "image/png" },
      { url: `${basePath}/icons/icon-512.png`, sizes: "512x512", type: "image/png" },
    ],
    apple: [
      {
        url: `${basePath}/icons/apple-touch-icon.png`,
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
};

export const viewport: Viewport = {
  themeColor: "#0b1020",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="de" suppressHydrationWarning>
      <body>
        {/* Applies saved night mode, dimmer and collapsed bar before first paint (no bright flash outdoors). */}
        <script dangerouslySetInnerHTML={{ __html: outdoorBootScript() }} />
        <PwaUpdateNotice />
        {children}
      </body>
    </html>
  );
}
