import type { MetadataRoute } from "next";

// Keep manifest URLs correct for both the root build and GitHub Pages
// (/substorm-aurora-forecast/). Next prefixes the manifest route itself.
const basePath = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, "");

// Required for the static GitHub Pages export.
export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: `${basePath}/`,
    name: "Substurm-Vorhersage · Polarlicht",
    short_name: "Polarlicht",
    description:
      "Substurm-Vorhersage, Polarlicht-Oval und lokale Sichtbarkeit für die Beobachtung vor Ort.",
    lang: "de",
    dir: "ltr",
    start_url: `${basePath}/`,
    scope: `${basePath}/`,
    display: "standalone",
    background_color: "#0b1020",
    theme_color: "#0b1020",
    categories: ["weather", "utilities"],
    icons: [
      {
        src: `${basePath}/icons/icon-192.png`,
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: `${basePath}/icons/icon-512.png`,
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: `${basePath}/icons/icon-maskable-512.png`,
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
