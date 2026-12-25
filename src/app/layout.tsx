import type { Metadata } from "next";
import { outdoorBootScript } from "@/lib/outdoor-settings";
import "./globals.css";

export const metadata: Metadata = {
  title: "Substurm-Vorhersage · Polarlicht durch magnetische Rekonnexion",
  description:
    "Deterministische WINDMI-Vorhersage und probabilistisches Modell für Substurm-Onsets aus Solarwind-Daten.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="de" suppressHydrationWarning>
      <body>
        {/* Applies saved night mode and dimmer before first paint (no bright flash outdoors). */}
        <script dangerouslySetInnerHTML={{ __html: outdoorBootScript() }} />
        {children}
      </body>
    </html>
  );
}
