"use client";

import { useState } from "react";
import type { LocalConditionsState } from "@/components/useLocalConditions";
import { DARK_SUN_ALT_DEG } from "@/lib/local-sky";
import { PLACES_MAX, PLACE_NAME_MAX_LENGTH } from "@/lib/places";
import MaterialIcon from "@/components/MaterialIcon";
import OvalDirection from "@/components/OvalDirection";
import PlaceSearch from "@/components/PlaceSearch";

function fmt(x: number, digits = 1): string {
  const rounded = Number(x.toFixed(digits));
  const sign = rounded < 0 ? "−" : "";
  const text = Math.abs(rounded).toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${sign}${text}`;
}

function coordInput(value: number): string {
  const rounded = Number(value.toFixed(4));
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

function fmtPlaceCoords(lat: number, lon: number): string {
  const latText = `${fmt(Math.abs(lat), 2)}° ${lat < 0 ? "S" : "N"}`;
  const lonText = `${fmt(Math.abs(lon), 2)}° ${lon < 0 ? "W" : "O"}`;
  return `${latText}, ${lonText}`;
}

function fmtSine(value: number | null, unit: string, digits = 0): string {
  if (value === null || !Number.isFinite(value)) return "–";
  const rounded = Number(value.toFixed(digits));
  const sign = rounded < 0 ? "−" : rounded > 0 ? "+" : "";
  return `${sign}${fmt(Math.abs(rounded), digits)} ${unit}`;
}

export default function LocalVisibility({ conditions }: { conditions: LocalConditionsState }) {
  const {
    latText,
    lonText,
    setLatText,
    setLonText,
    lat,
    lon,
    valid,
    geoError,
    geoLoading,
    locate,
    cloud,
    cloudError,
    cloudLoading,
    apparentTempC,
    windKmh,
    precipMm,
    result,
    ovalPosition,
    oval,
    places,
    activePlaceId,
    selectPlace,
    savePlace,
    removePlace,
  } = conditions;

  const [placeName, setPlaceName] = useState("");
  const [placeNotice, setPlaceNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(
    null,
  );

  const handleSavePlace = () => {
    const cleanName = placeName.trim().replace(/\s+/g, " ");
    const error = savePlace(placeName);
    if (error) {
      setPlaceNotice({ kind: "error", text: error });
      return;
    }
    setPlaceNotice({
      kind: "ok",
      text: `„${cleanName.slice(0, PLACE_NAME_MAX_LENGTH)}“ gespeichert und ausgewählt.`,
    });
    setPlaceName("");
  };

  const handlePlaceFromSearch = (place: { name: string; lat: number; lon: number }) => {
    setLatText(coordInput(place.lat));
    setLonText(coordInput(place.lon));
    setPlaceName(place.name.slice(0, PLACE_NAME_MAX_LENGTH));
    setPlaceNotice(null);
  };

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
    } else if (!ovalPosition || ovalPosition.zone === "unavailable") {
      assessment = `Es ist dunkel. ${ovalPosition?.detail ?? "Das Oval ist derzeit nicht verfügbar."}`;
    } else {
      assessment = `Es ist dunkel. ${ovalPosition.detail}`;
    }
  }

  return (
    <div className="card" id="lokale-sichtbarkeit" style={{ marginTop: 0 }}>
      <div className="section-head" style={{ marginBottom: 4 }}>
        <h3>Lokale Sichtbarkeit: Standort, Dunkelheit und Wolken</h3>
        <span className="muted">Näherung · keine Vorhersage für Ihren Ort</span>
      </div>
      <p className="muted">
        Das Oval beschreibt die Aktivität über dem Polarlichtgürtel, nicht die Sichtbarkeit an
        einem Ort. Hier werden Ihr Standort, die Dunkelheit und die aktuelle Bewölkung mit dem
        Oval verglichen. Geomagnetische Breite und MLT werden als CGM-Näherung (Bezugsjahr 2025,
        110 km) passend zum Oval berechnet; unter 20° N und auf der Südhalbkugel gilt eine
        Dipol-Näherung. Die Angaben sind ein Anhaltspunkt.
      </p>
      <PlaceSearch onSelect={handlePlaceFromSearch} />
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
        <button type="button" onClick={locate} disabled={geoLoading} className="place-locate">
          {geoLoading ? "Standort wird gesucht …" : "Meinen Standort verwenden"}
        </button>
      </div>
      {geoError ? <div className="alert warn">{geoError}</div> : null}
      {!valid ? (
        <div className="alert warn">Bitte gültige Koordinaten eingeben (Breite −90 bis 90, Länge −180 bis 180).</div>
      ) : null}

      <section className="places-box" aria-labelledby="places-title">
        <div className="section-head" style={{ marginBottom: 4 }}>
          <h4 id="places-title">Gespeicherte Orte</h4>
          <span className="muted">
            {places.length} von {PLACES_MAX} gespeichert · nur lokal im Browser
          </span>
        </div>
        {places.length > 0 ? (
          <div className="place-list" data-place-list>
            {places.map((place) => {
              const active = activePlaceId === place.id;
              return (
                <div className={`place-item${active ? " active" : ""}`} key={place.id}>
                  <button
                    type="button"
                    className="place-switch"
                    aria-pressed={active}
                    onClick={() => {
                      selectPlace(place.id);
                      setPlaceNotice(null);
                    }}
                    data-place-select={place.name}
                  >
                    <span className="place-name">{place.name}</span>
                    <span className="place-coords">{fmtPlaceCoords(place.lat, place.lon)}</span>
                  </button>
                  <button
                    type="button"
                    className="place-remove"
                    aria-label={`Ort ${place.name} löschen`}
                    title="Ort löschen"
                    onClick={() => {
                      removePlace(place.id);
                      setPlaceNotice(null);
                    }}
                    data-place-remove={place.name}
                  >
                    <MaterialIcon name="close" />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="muted">
            Noch keine Orte gespeichert. Koordinaten oben eingeben oder „Meinen Standort
            verwenden“ wählen und mit Namen speichern.
          </p>
        )}
        <form
          className="place-save"
          onSubmit={(e) => {
            e.preventDefault();
            handleSavePlace();
          }}
        >
          <label>
            Name für diesen Ort
            <input
              type="text"
              value={placeName}
              onChange={(e) => setPlaceName(e.target.value)}
              placeholder="z. B. Tromsø"
              maxLength={PLACE_NAME_MAX_LENGTH}
              aria-label="Name für den aktuellen Ort"
              data-place-name-input
            />
          </label>
          <button
            type="submit"
            className="place-save-btn"
            disabled={!valid || places.length >= PLACES_MAX}
            data-place-save
          >
            Ort speichern
          </button>
        </form>
        {places.length >= PLACES_MAX ? (
          <p className="muted">
            Maximal {PLACES_MAX} Orte. Lösche einen Ort, um einen neuen zu speichern.
          </p>
        ) : null}
        {placeNotice ? (
          <p
            className={`place-notice${placeNotice.kind === "error" ? " place-notice-error" : ""}`}
            role={placeNotice.kind === "error" ? "alert" : "status"}
            data-place-notice
          >
            {placeNotice.text}
          </p>
        ) : null}
      </section>

      {result ? (
        <>
          <dl className="kv" style={{ marginTop: 10 }}>
            <dt>
              {result.coordSystem === "cgm"
                ? "Korrigierte geomagnetische Breite (CGM, Näherung)"
                : "Geomagnetische Breite (Dipol-Näherung)"}
            </dt>
            <dd>{fmt(result.gmLat, 1)}°</dd>
            <dt>
              {result.coordSystem === "cgm"
                ? "Magnetische Ortszeit (MLT, CGM)"
                : "Magnetische Ortszeit (MLT, Dipol)"}
            </dt>
            <dd>{fmt(result.mlt, 1)} h {result.mlt < 6 || result.mlt >= 18 ? "(Nacht/Abend)" : result.mlt < 12 ? "(Morgen)" : "(Tag)"}</dd>
            {ovalPosition ? (
              <>
                <dt>Lage zum Oval</dt>
                <dd>{ovalPosition.headline}</dd>
              </>
            ) : null}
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
            <dt>Gefühlt (Open-Meteo)</dt>
            <dd>
              {cloudLoading
                ? "lädt …"
                : apparentTempC === null
                  ? "–"
                  : `${fmt(apparentTempC, 0)} °C`}
            </dd>
            <dt>Wind</dt>
            <dd>{cloudLoading ? "lädt …" : windKmh === null ? "–" : `${fmt(windKmh, 0)} km/h`}</dd>
            <dt>Regen jetzt</dt>
            <dd>{cloudLoading ? "lädt …" : precipMm === null ? "–" : `${fmt(precipMm, 1)} mm/h`}</dd>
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
          <OvalDirection lat={lat} lon={lon} result={result} />
          <p className="muted" style={{ marginTop: 8 }}>
            Oval nach Feldstein-Starkov aus dem WINDMI-Modell-AL (Erdezeit{" "}
            {oval ? new Date(oval.earthTime).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC" : "–"}).
            MLT und Sonnenhöhe gelten für den aktuellen Zeitpunkt. Wetterdaten: Open-Meteo
            (CC BY 4.0). Wolken und Dunkelheit sagen nichts über die tatsächliche Stärke eines
            Substurms; das Oval ist eine Statistik. Gefühlte Temperatur:{" "}
            {fmtSine(apparentTempC, "°C", 0)}.
          </p>
        </>
      ) : null}
    </div>
  );
}
