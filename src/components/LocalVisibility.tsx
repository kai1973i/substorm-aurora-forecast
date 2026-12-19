"use client";

import { useEffect, useMemo, useState } from "react";
import type { AuroralOval } from "@/lib/auroral-oval";

type OvalWithTime = AuroralOval & { earthTime: string };

const DEG = Math.PI / 180;
// Geomagnetic north pole (dipole, IGRF-14/WMM2025), same approximation as the OVATION comparison.
const POLE_LAT = 80.85 * DEG;
const POLE_LON = -72.76 * DEG;

function geomagCoords(latDeg: number, lonDeg: number): { lat: number; relLon: number } {
  const lat = latDeg * DEG;
  const dLon = lonDeg * DEG - POLE_LON;
  const latM = Math.asin(
    Math.sin(lat) * Math.sin(POLE_LAT) +
      Math.cos(lat) * Math.cos(POLE_LAT) * Math.cos(dLon),
  );
  const relLon = Math.atan2(
    Math.cos(lat) * Math.sin(dLon),
    Math.sin(lat) * Math.cos(POLE_LAT) - Math.cos(lat) * Math.sin(POLE_LAT) * Math.cos(dLon),
  );
  return { lat: latM / DEG, relLon };
}

function solarAltitude(latDeg: number, lonDeg: number, date: Date): { alt: number; decl: number } {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const dayOfYear = (date.getTime() - start) / 86_400_000;
  const decl =
    -23.44 * DEG * Math.cos((2 * Math.PI * (dayOfYear + 10)) / 365.25);
  const hours = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  const hourAngle = (hours + lonDeg / 15 - 12) * 15 * DEG;
  const lat = latDeg * DEG;
  const sinAlt =
    Math.sin(lat) * Math.sin(decl) +
    Math.cos(lat) * Math.cos(decl) * Math.cos(hourAngle);
  return { alt: Math.asin(Math.max(-1, Math.min(1, sinAlt))) / DEG, decl };
}

function boundaryAtMlt(
  sectors: AuroralOval["sectors"],
  mlt: number,
  key: "equatorwardLat" | "diffuseLat",
): number | null {
  if (sectors.length === 0) return null;
  const pts = [...sectors].sort((a, b) => a.mlt - b.mlt);
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const span = ((b.mlt - a.mlt + 24) % 24) || 24;
    const d = (mlt - a.mlt + 24) % 24;
    if (d <= span + 1e-9) {
      const w = span > 0 ? d / span : 0;
      return a[key] + (b[key] - a[key]) * w;
    }
  }
  return null;
}

function fmt(x: number, digits = 1): string {
  return x.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export default function LocalVisibility({ oval }: { oval: OvalWithTime | null }) {
  const [latText, setLatText] = useState("60.17");
  const [lonText, setLonText] = useState("24.94");
  const [geoError, setGeoError] = useState<string | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);
  const [cloud, setCloud] = useState<number | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  const lat = Number(latText.replace(",", "."));
  const lon = Number(lonText.replace(",", "."));
  const valid =
    Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!valid) return;
    const controller = new AbortController();
    setCloudError(null);
    fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=cloud_cover&timezone=UTC`,
      { signal: controller.signal },
    )
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<{ current?: { cloud_cover?: number } }>;
      })
      .then((json) => {
        const c = json.current?.cloud_cover;
        if (typeof c === "number" && Number.isFinite(c)) setCloud(c);
        else throw new Error("Keine Bewölkung in der Antwort");
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        setCloud(null);
        setCloudError(e instanceof Error ? e.message : "Unbekannter Fehler");
      });
    return () => controller.abort();
  }, [lat, lon, valid]);

  const result = useMemo(() => {
    if (!valid) return null;
    const gmPoint = geomagCoords(lat, lon);
    const sun = solarAltitude(lat, lon, now);
    const gmSun = geomagCoords(sun.decl / DEG, -15 * (now.getUTCHours() + now.getUTCMinutes() / 60 - 12));
    const mlt = (((12 + (gmPoint.relLon - gmSun.relLon) / DEG / 15) % 24) + 24) % 24;
    const mainBoundary = oval ? boundaryAtMlt(oval.sectors, mlt, "equatorwardLat") : null;
    const diffuseBoundary = oval ? boundaryAtMlt(oval.sectors, mlt, "diffuseLat") : null;
    return {
      gmLat: gmPoint.lat,
      mlt,
      sunAlt: sun.alt,
      mainBoundary,
      diffuseBoundary,
    };
  }, [valid, lat, lon, now, oval]);

  const locate = () => {
    if (!("geolocation" in navigator)) {
      setGeoError("Standortbestimmung wird von diesem Browser nicht unterstützt.");
      return;
    }
    setGeoLoading(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatText(pos.coords.latitude.toFixed(3));
        setLonText(pos.coords.longitude.toFixed(3));
        setGeoLoading(false);
      },
      (err) => {
        setGeoError(
          err.code === err.PERMISSION_DENIED
            ? "Standort nicht freigegeben. Bitte Breite und Länge oben eingeben."
            : "Standort konnte nicht bestimmt werden. Bitte Breite und Länge oben eingeben.",
        );
        setGeoLoading(false);
      },
      { timeout: 10_000, maximumAge: 300_000 },
    );
  };

  let assessment: string | null = null;
  if (result) {
    const dark = result.sunAlt < -6;
    const cloudy = cloud !== null && cloud >= 80;
    if (!dark) {
      assessment =
        "Es ist zu hell: Die Sonne steht nur " +
        fmt(result.sunAlt, 0) +
        "° unter oder über dem Horizont. Polarlicht ist nur bei Dunkelheit sichtbar (Sonnenhöhe unter −6°).";
    } else if (cloudy) {
      assessment = `Es ist dunkel, aber stark bewölkt (${fmt(cloud ?? 0, 0)} %). Der Himmel ist voraussichtlich verdeckt.`;
    } else if (result.mainBoundary === null) {
      assessment = "Es ist dunkel. Das Oval ist derzeit nicht verfügbar.";
    } else if (result.gmLat < result.mainBoundary) {
      assessment =
        "Es ist dunkel. Ihr Ort liegt äquatorwärts der Hauptgrenze des Ovals (" +
        fmt(result.mainBoundary, 1) +
        "°). Sichtbar ist Polarlicht eher bei höherer Aktivität; der Ort liegt aber noch innerhalb des erweiterten Bereichs bis zur diffusen Grenze.";
    } else {
      assessment =
        "Es ist dunkel, und Ihr Ort liegt im Bereich des Ovals oder polwärts davon. Bei klarem Himmel sind Polarlichtbögen möglich.";
    }
  }

  return (
    <div className="card" style={{ marginTop: 14 }}>
      <div className="section-head" style={{ marginBottom: 4 }}>
        <h3>Lokale Sichtbarkeit: Standort, Dunkelheit und Wolken</h3>
        <span className="muted">Näherung · keine Vorhersage für Ihren Ort</span>
      </div>
      <p className="muted">
        Das Oval beschreibt die Aktivität über dem Polarlichtgürtel, nicht die Sichtbarkeit an
        einem Ort. Hier werden Ihr Standort, die Dunkelheit und die aktuelle Bewölkung mit dem
        Oval verglichen. Geomagnetische Breite ist eine Dipol-Näherung (geomagnetischer Pol
        80,85° N, 72,76° W), nicht die korrigierte Breite des Ovals. Die Angaben sind ein
        Anhaltspunkt.
      </p>
      <div className="controls">
        <label>
          Breite (°N)
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            value={latText}
            onChange={(e) => setLatText(e.target.value)}
            aria-label="Breitengrad in Grad Nord"
          />
        </label>
        <label>
          Länge (°O)
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            value={lonText}
            onChange={(e) => setLonText(e.target.value)}
            aria-label="Längengrad in Grad Ost"
          />
        </label>
        <button type="button" onClick={locate} disabled={geoLoading}>
          {geoLoading ? "Standort wird gesucht …" : "Meinen Standort verwenden"}
        </button>
      </div>
      {geoError ? <div className="alert warn">{geoError}</div> : null}
      {!valid ? (
        <div className="alert warn">Bitte gültige Koordinaten eingeben (Breite −90 bis 90, Länge −180 bis 180).</div>
      ) : null}
      {result ? (
        <>
          <dl className="kv" style={{ marginTop: 10 }}>
            <dt>Geomagnetische Breite (Näherung)</dt>
            <dd>{fmt(result.gmLat, 1)}°</dd>
            <dt>Magnetische Ortszeit (MLT)</dt>
            <dd>{fmt(result.mlt, 1)} h {result.mlt < 6 || result.mlt >= 18 ? "(Nacht/Abend)" : result.mlt < 12 ? "(Morgen)" : "(Tag)"}</dd>
            <dt>Sonnenhöhe</dt>
            <dd>{fmt(result.sunAlt, 1)}°</dd>
            <dt>Bewölkung (Open-Meteo)</dt>
            <dd>
              {cloudError
                ? `nicht verfügbar (${cloudError})`
                : cloud !== null
                  ? `${fmt(cloud, 0)} %`
                  : "lädt …"}
            </dd>
            {oval ? (
              <>
                <dt>Ovalgrenze bei dieser MLT (Hauptoval)</dt>
                <dd>
                  {result.mainBoundary !== null ? `${fmt(result.mainBoundary, 1)}°` : "–"}
                </dd>
                <dt>Diffuse Grenze bei dieser MLT</dt>
                <dd>{result.diffuseBoundary !== null ? `${fmt(result.diffuseBoundary, 1)}°` : "–"}</dd>
                <dt>Abstand zur Hauptgrenze</dt>
                <dd>
                  {result.mainBoundary !== null
                    ? `${result.gmLat >= result.mainBoundary ? "+" : "−"}${fmt(Math.abs(result.gmLat - result.mainBoundary), 1)}° ${result.gmLat >= result.mainBoundary ? "polwärts" : "äquatorwärts"}`
                    : "–"}
                </dd>
              </>
            ) : null}
          </dl>
          {assessment ? (
            <div className="alert" style={{ marginTop: 10 }}>{assessment}</div>
          ) : null}
          <p className="muted" style={{ marginTop: 8 }}>
            Oval nach Feldstein-Starkov aus dem WINDMI-Modell-AL (Erdezeit{" "}
            {oval ? new Date(oval.earthTime).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC" : "–"}).
            MLT und Sonnenhöhe gelten für den aktuellen Zeitpunkt. Wetterdaten: Open-Meteo
            (CC BY 4.0). Wolken und Dunkelheit sagen nichts über die tatsächliche Stärke eines
            Substurms; das Oval ist eine Statistik.
          </p>
        </>
      ) : null}
    </div>
  );
}
