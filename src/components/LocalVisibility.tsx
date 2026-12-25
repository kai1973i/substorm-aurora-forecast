"use client";

import type { LocalConditionsState } from "@/components/useLocalConditions";
import { DARK_SUN_ALT_DEG } from "@/lib/local-sky";

function fmt(x: number, digits = 1): string {
  return x.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export default function LocalVisibility({ conditions }: { conditions: LocalConditionsState }) {
  const {
    latText,
    lonText,
    setLatText,
    setLonText,
    valid,
    geoError,
    geoLoading,
    locate,
    cloud,
    cloudError,
    cloudLoading,
    result,
    oval,
  } = conditions;

  let assessment: string | null = null;
  if (result) {
    const dark = result.sunAlt < DARK_SUN_ALT_DEG;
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
    <div className="card" id="lokale-sichtbarkeit" style={{ marginTop: 14 }}>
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
                : cloudLoading
                  ? "lädt …"
                  : cloud !== null
                    ? `${fmt(cloud, 0)} %`
                    : "–"}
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
