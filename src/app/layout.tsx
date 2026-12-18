import type { Metadata } from "next";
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
    <html lang="de">
      <body>{children}</body>
    </html>
  );
}
