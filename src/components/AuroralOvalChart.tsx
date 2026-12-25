"use client";

import React from "react";
import type { AuroralOval } from "@/lib/auroral-oval";

interface AuroralOvalChartProps {
  oval: AuroralOval;
  ariaLabel?: string;
  /** Current MLT of the selected location in hours (0..24), if available. */
  siteMlt?: number | null;
  /** Geomagnetic latitude of the selected location in degrees (dipole approximation). */
  siteGmLat?: number | null;
  /** Legend text for the location marker, e.g. "Standort (MLT 18,4 h, geomagn. Breite 62,1°)". */
  siteLabel?: string;
}

const W = 460;
const H = 460;
const CX = 230;
const CY = 228;
const R = 160;
const LAT_MIN = 40;
const LAT_MAX = 90;

function radius(lat: number): number {
  return ((LAT_MAX - lat) / (LAT_MAX - LAT_MIN)) * R;
}

function polar(mlt: number, lat: number): [number, number] {
  const r = radius(lat);
  const ang = (mlt / 24) * Math.PI * 2;
  return [CX + r * Math.sin(ang), CY + r * Math.cos(ang)];
}

function pathFrom(mlt: number[], lat: number[]): string {
  let d = "";
  for (let i = 0; i < mlt.length && i < lat.length; i++) {
    const [x, y] = polar(mlt[i], lat[i]);
    d += `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
  }
  return d;
}

function bandPath(
  mlt: number[],
  outerLat: number[],
  innerLat: number[],
): string {
  let d = "";
  for (let i = 0; i < mlt.length; i++) {
    const [x, y] = polar(mlt[i], outerLat[i]);
    d += `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
  }
  for (let i = mlt.length - 1; i >= 0; i--) {
    const [x, y] = polar(mlt[i], innerLat[i]);
    d += `L${x.toFixed(1)},${y.toFixed(1)}`;
  }
  return d + "Z";
}

const MLT_MAIN: Record<number, string> = {
  0: "00",
  6: "06",
  12: "12",
  18: "18",
};
const MLT_MINOR = [3, 9, 15, 21];

export default function AuroralOvalChart({
  oval,
  ariaLabel = "Polarlicht-Oval in magnetischer Breite über magnetischer Ortszeit",
  siteMlt = null,
  siteGmLat = null,
  siteLabel = "Standort",
}: AuroralOvalChartProps) {
  const mlt = oval.mlt;
  const site =
    typeof siteMlt === "number" && Number.isFinite(siteMlt)
      ? ((siteMlt % 24) + 24) % 24
      : null;
  const siteLatRaw =
    typeof siteGmLat === "number" && Number.isFinite(siteGmLat) ? siteGmLat : null;
  const siteLatClamped =
    siteLatRaw !== null ? Math.max(LAT_MIN, Math.min(LAT_MAX, siteLatRaw)) : null;
  const siteEnd = site !== null ? polar(site, LAT_MIN) : null;
  const sitePoint =
    site !== null && siteLatClamped !== null ? polar(site, siteLatClamped) : null;
  const chartAriaLabel =
    site !== null && siteLatRaw !== null
      ? `${ariaLabel}; Standort bei MLT ${site.toFixed(1).replace(".", ",")} h und ${siteLatRaw.toFixed(1).replace(".", ",")}° geomagnetischer Breite`
      : ariaLabel;
  const pole = pathFrom(mlt, oval.polewardLat);
  const equ = pathFrom(mlt, oval.equatorwardLat);
  const diffuse = pathFrom(mlt, oval.diffuseLat);
  const diffuseBand = bandPath(mlt, oval.equatorwardLat, oval.diffuseLat);
  const mainBand = bandPath(mlt, oval.polewardLat, oval.equatorwardLat);
  const outerLat = LAT_MIN;

  const mltLabelPos = (
    t: number,
    extra: number,
  ): [number, number, "middle" | "start" | "end"] => {
    const ang = (t / 24) * Math.PI * 2;
    const s = Math.sin(ang);
    const c = Math.cos(ang);
    const r = R + extra;
    const x = CX + r * s;
    const y = CY + r * c;
    const anchor: "middle" | "start" | "end" =
      Math.abs(s) < 0.25 ? "middle" : s > 0 ? "start" : "end";
    return [x, y + (c > 0.5 ? 5 : c < -0.5 ? -1 : 4), anchor];
  };

  return (
    <div className="oval-wrap">
      <div className="chart-legend">
        <span className="legend-item">
          <span
            className="legend-swatch"
            style={{ borderTop: "3px solid var(--violet)", background: "transparent" }}
          />
          Polwärtige Grenze
        </span>
        <span className="legend-item">
          <span
            className="legend-swatch"
            style={{ borderTop: "3px solid var(--accent)", background: "transparent" }}
          />
          Äquatorwärtige Grenze
        </span>
        <span className="legend-item">
          <span
            className="legend-swatch"
            style={{ borderTop: "2px dashed var(--muted)", background: "transparent" }}
          />
          Diffuses Polarlicht
        </span>
        {site !== null ? (
          <span className="legend-item" data-oval-site-legend>
            <span
              className="legend-swatch"
              style={{ borderTop: "2px dashed var(--warn)", background: "transparent" }}
            />
            {siteLabel}
          </span>
        ) : null}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="oval-svg"
        role="img"
        aria-label={chartAriaLabel}
      >
        {/* latitude rings */}
        {[50, 60, 70, 80].map((lat) => (
          <circle
            key={`ring${lat}`}
            cx={CX}
            cy={CY}
            r={radius(lat)}
            className="grid"
            fill="none"
          />
        ))}
        <circle cx={CX} cy={CY} r={R} className="oval-edge" fill="none" />

        {/* MLT spokes */}
        {[0, 3, 6, 9, 12, 15, 18, 21].map((t) => {
          const [x2, y2] = polar(t, outerLat);
          return (
            <line
              key={`spoke${t}`}
              x1={CX}
              y1={CY}
              x2={x2}
              y2={y2}
              className="spoke"
            />
          );
        })}

        {/* diffuse aurora and main oval bands */}
        <path d={diffuseBand} fill="rgba(181, 140, 255, 0.10)" stroke="none" />
        <path d={mainBand} fill="rgba(110, 168, 255, 0.22)" stroke="none" />

        {/* boundaries */}
        <path d={diffuse} fill="none" stroke="var(--muted)" strokeWidth={1.4} strokeDasharray="5 4" />
        <path d={pole} fill="none" stroke="var(--violet)" strokeWidth={2} />
        <path d={equ} fill="none" stroke="var(--accent)" strokeWidth={2} />

        {/* latitude labels on the 22.5 MLT diagonal */}
        {[50, 60, 70, 80].map((lat) => {
          const [x, y] = polar(22.5, lat);
          return (
            <text key={`lat${lat}`} x={x} y={y + 4} textAnchor="middle" className="ring-label">
              {lat}°
            </text>
          );
        })}

        {/* current MLT and site point (MLT, geomagnetic latitude) of the location */}
        {site !== null && siteEnd !== null ? (
          <g data-oval-site-marker>
            <line
              x1={CX}
              y1={CY}
              x2={siteEnd[0]}
              y2={siteEnd[1]}
              className="site-mlt-line"
            />
            <circle cx={siteEnd[0]} cy={siteEnd[1]} r={4.5} className="site-mlt-dot" />
            {sitePoint !== null ? (
              <g data-oval-site-point>
                <circle
                  cx={sitePoint[0]}
                  cy={sitePoint[1]}
                  r={10}
                  className="site-point-halo"
                />
                <circle cx={sitePoint[0]} cy={sitePoint[1]} r={5.5} className="site-point" />
              </g>
            ) : null}
          </g>
        ) : null}

        {/* MLT labels */}
        {Object.entries(MLT_MAIN).map(([key, label]) => {
          const t = Number(key);
          const [x, y, anchor] = mltLabelPos(t, 25);
          return (
            <text key={`mlt${t}`} x={x} y={y} textAnchor={anchor} className="mlt-main">
              {label}
            </text>
          );
        })}
        {MLT_MINOR.map((t) => {
          const [x, y, anchor] = mltLabelPos(t, 22);
          return (
            <text key={`mlt${t}`} x={x} y={y} textAnchor={anchor} className="mlt-label">
              {String(t).padStart(2, "0")}
            </text>
          );
        })}
      </svg>
    </div>
  );
}
