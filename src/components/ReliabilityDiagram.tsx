"use client";

export interface ReliabilityPoint {
  predicted: number;
  observed: number;
  lower95: number;
  upper95: number;
}

export default function ReliabilityDiagram({
  points,
  label,
}: {
  points: ReliabilityPoint[];
  label: string;
}) {
  const left = 44;
  const top = 14;
  const size = 260;
  const x = (value: number) => left + value * size;
  const y = (value: number) => top + (1 - value) * size;

  return (
    <svg
      className="reliability-svg"
      viewBox="0 0 330 320"
      role="img"
      aria-label={label}
    >
      {[0, 0.25, 0.5, 0.75, 1].map((tick) => (
        <g key={tick}>
          <line x1={x(0)} y1={y(tick)} x2={x(1)} y2={y(tick)} className="reliability-grid" />
          <line x1={x(tick)} y1={y(0)} x2={x(tick)} y2={y(1)} className="reliability-grid" />
          <text x={x(tick)} y={y(0) + 18} textAnchor="middle" className="reliability-label">
            {(tick * 100).toLocaleString("de-DE")}%
          </text>
          <text x={left - 7} y={y(tick) + 4} textAnchor="end" className="reliability-label">
            {(tick * 100).toLocaleString("de-DE")}%
          </text>
        </g>
      ))}
      <line
        x1={x(0)}
        y1={y(0)}
        x2={x(1)}
        y2={y(1)}
        className="reliability-reference"
      />
      {points.map((point, index) => (
        <g key={`${point.predicted}-${index}`}>
          <line
            x1={x(point.predicted)}
            x2={x(point.predicted)}
            y1={y(point.lower95)}
            y2={y(point.upper95)}
            stroke="var(--warn)"
            strokeWidth={2}
          />
          <circle
            cx={x(point.predicted)}
            cy={y(point.observed)}
            r={4}
            fill="var(--accent)"
          />
        </g>
      ))}
      <text x={left + size / 2} y={315} textAnchor="middle" className="reliability-label">
        Mittlere Prognose
      </text>
      <text
        x={12}
        y={top + size / 2}
        textAnchor="middle"
        className="reliability-label"
        transform={`rotate(-90 12 ${top + size / 2})`}
      >
        Beobachtete Rate
      </text>
    </svg>
  );
}
