# Substurm-Onset-Modellgewichte (v5)

Dieses Verzeichnis enthält die trainierten Modellgewichte und Metadaten des
eigenen Substurm-Onset-Modells aus dem Projekt `substorm-onset-forecast`
(v5): 99 Features (64 Basismerkmale + 35 erweiterte Merkmale), LightGBM/XGBoost
und die Horizonte 15/30/60 min.

Die Dateien liegen unter `public/models/substorm-onset/`, damit der
Next.js-Build für GitHub Pages sie als statische Dateien übernimmt. Der Browser
lädt sie zur Laufzeit unter `<basePath>/models/substorm-onset/`
(`loadSubstormOnsetModels` in `src/lib/substorm-onset-models.ts`, Kachel
`src/components/OnsetCard.tsx`, Koordination `src/components/OnsetLiveSection.tsx`,
Status und Quellenpolitik in `src/lib/substorm-onset.ts`, Feature-Pipeline in
`src/lib/substorm-onset-features.ts`). Die Gewichte wurden mit
Newell-&-Gjerloev-(2011)-Labels trainiert; die SuperMAG-Nutzungsregeln sind zu
beachten (siehe unten).

## Dateien

| Datei | Inhalt |
| --- | --- |
| `lightgbm_h15.txt`, `lightgbm_h30.txt`, `lightgbm_h60.txt` | LightGBM-Booster (Textmodell, je ein Horizont) |
| `xgboost_h15.json`, `xgboost_h30.json`, `xgboost_h60.json` | XGBoost-Booster (JSON, je ein Horizont) |
| `live_models.json` | Metadaten: Feature-Reihenfolge, Kalibratoren, Schwellen, Hashes, Feature-Vertrag |

Die Datei `live_models.json` ist ein bereinigtes `live_models.json` ohne lokale
Pfade und ohne Rohdaten. Der Parser in `src/lib/substorm-onset-models.ts` prüft
Feature-Vertrag, Modellnamen und Kalibratoren. Die Größen und
SHA-256-Prüfsummen der sechs Booster stehen in `live_models.json["files"]` und
werden von `tests/substorm-onset.test.ts` geprüft.

Die aggregierten Kennzahlen der Kachel (TSS, HSS, PR-AUC, Brier, ECE,
Reliabilitäts-Bins, Betriebspunkte) stehen außerhalb dieses Verzeichnisses in
`public/data/onset-holdout.json` (Dateiname historisch). Sie stammen aus dem
v5-Trainingsbericht und beziehen sich auf das Kalibrierfenster 2025-11-01 bis
2026-10-31 21:00 UTC. Sie sind keine unabhängige Holdout-Leistung. Das
Testfenster 2026-11-01 bis 2027-10-31 ist gesperrt und nicht ausgewertet. Die
Schwellen stimmen mit `live_models.json` überein.

## Modell

- Zwei Modellfamilien (LightGBM, XGBoost) × drei Horizonte (15, 30, 60 min);
  Ausgabe ist die Wahrscheinlichkeit eines Substurm-Onsets in den nächsten
  `h` Minuten ab Ausgabezeit `t`.
- Labels: ausschließlich Newell & Gjerloev (2011). Forsyth- und
  Ohtani-Gjerloev-Listen wurden weder trainiert noch gemischt.
- Training: voller Trainingssplit 1995-01-01 06:00 bis 2024-12-31 20:59 UTC;
  Early Stopping auf der Validierung 2025-01-01 bis 2025-10-31 20:59 UTC;
  danach Refit mit der gewählten Rundenzahl auf Training + Validierung. Ein Seed,
  je Modell und Horizont bis zu 300 Bäume; Early Stopping (20 Runden Geduld) wählte
  256–300 Runden. Das Limit 300 folgt dem h=60-Vergleich 100/200/300 auf der
  Validierung 2025 einschließlich 1-%- und 5-%-Alarmbudget; keine 3-Seed-Ensembles.
  Der Test 2026-11-01 bis 2027-10-31 wurde nicht verwendet.
- Kalibrierung: `isotonic_linear` im Fenster 2025-11-01 00:00 bis
  2026-10-31 21:00 UTC (365 Tage nominal). Schwellen `tss_optimal`,
  `alarm_budget_1pct`, `alarm_budget_5pct` je Modell und Horizont in
  `live_models.json`. Es ist kein operativer Betriebspunkt festgelegt.

## Feature-Vertrag

Die exakte Spaltenreihenfolge steht in `live_models.json["feature_columns"]`
(99 Spalten); alle Booster erwarten diese Reihenfolge und keine andere.

- **Raster:** 1 Minute, UTC. Ausgabezeit `t` nutzt ausschließlich Minuten im
  Lookback `[t - 375 min, t)`. Basisstatistiken nutzen `[t - 120 min, t)`;
  erweiterte Merkmale nutzen zusätzlich Kontext bis 360 Minuten. Ein
  `*_last`-Wert ist der Rohwert der Minute `t - 1 min`.
- **Basisvariablen:** `bt`, `bx_gsm`, `by_gsm`, `bz_gsm` (nT), `vx` (km/s,
  GSE; im Live-Betrieb der tatsächliche SWPC-Wert `proton_vx_gse` aus
  `rtsw_wind_1m.json`, Rückfall `-speed` nur bei fehlendem oder ungültigem
  Wert), `speed` (km/s, Betrag für die Kopplungen), `density` (cm⁻³),
  `temperature` (K), `pressure` (nPa).
  `pressure` ist im Training der OMNI-Flussdruck; im Live-Betrieb gilt
  `pressure = 2e-6 * density * speed^2`.
- **120-Minuten-Statistik:** je Basisvariable `mean`, `std`, `min`, `max`
  und `last`. Die Statistik nutzt die kausal vorwärts gefüllte Reihe;
  geschlossene Lücken von höchstens 5 Minuten werden gefüllt und maskiert,
  nie rückwärts und nie über längere Lücken. `std` mit `ddof = 1`; mindestens
  60 gültige Minuten. Eine am Rand noch offene Lücke wird nicht gefüllt.
- **Erweiterte Merkmale (35 aus 70 Kandidaten):** kurze Fenster (5/15/30/60
  min), Halb-Fenster-Steigungen/Delta, Bz-Südwärts-Anteile und Max-Runs,
  kurze Kopplungsintegrale/-spitzen, 180/360-min-Kontext, EWMA (30/60),
  Clock-Angle (`clock_sin/cos`), Druckverhältnis. Die Auswahl erfolgte per
  Ablation auf der Validierung 2025 (Top 35 nach Gain).
- **Kopplungen:** `newell = speed^(4/3) * bt^(2/3) * sin(theta_c/2)^(8/3)`
  mit `theta_c = atan2(by_gsm, bz_gsm)`;
  `epsilon = 1e7 * 1000 * (1e-9)^2 * (7 * 6371000)^2 * speed * bt^2 *
  sin(theta_c/2)^4` (W); `vbs = speed * max(0, -bz_gsm)`.
- **Geometrie:** `dipole_tilt_deg`, `ut_sin`/`ut_cos`, `season_sin`/`season_cos`
  wie in `features_v2.py`.
- **Zeitbasis:** Training auf OMNI (Erdzeit/Bow-Shock). Für SWPC-RTSW-Daten
  (L1-Rohzeit) muss zuerst kausal verschoben werden:
  `earth_time = floor_minute(observation_time + 1_410_000 km / speed)`;
  Zeilen mit `speed` außerhalb 150–2200 km/s oder Lag > 180 min entfallen;
  mehrere Zeilen in derselben Erde-Minute werden gemittelt. Nur Zeilen mit
  `earth_time < t` dürfen verwendet werden.
- **Quellenpolitik im Live-Betrieb:** SOLAR-1 primär, ACE nur als Backup,
  nie DSCOVR/IMAP; innerhalb eines Snapshots werden keine Quellen gemischt.
- **Ausgabezeit der Kachel:** jüngste Live-Beobachtungsminute (L1) + 1 Minute;
  es wird nie die Browseruhr als Ausgabezeit verwendet. Unter 50 % roher
  Abdeckung im 120-Minuten-Fenster oder unter 50 % gültigen IMF-/Plasma-Minuten
  wird keine Wahrscheinlichkeit ausgegeben. Bei Datenalter über 15 Minuten
  gilt Status `stale`.
- **Verlauf (Archiv und Rückblick):** Archiv der tatsächlich ausgegebenen
  Prognosen (Branch `onset-log`, ca. 32 Tage, 15-Minuten-Takt). Alternativ
  bewertet der Rückblick die letzten 6/12/24 h im 15-Minuten-Raster aus den
  aktuellen SWPC-Rohdaten mit denselben 99 Features und kausaler Füllung.
- **AL-Prüfung und Monitoring:** tägliche Auswertung des Archivs gegen
  AL-Onsets aus OMNI 1-min; sie ist keine Testfenster-Auswertung.

## Ausgabe und Kalibrierung

1. Roher Logit/Margin: LightGBM `raw_score=True`, XGBoost
   `output_margin=True`.
2. Kalibrierung: stückweise lineare Interpolation der Arrays
   `calibrator.scores` → `calibrator.fitted` (wie `numpy.interp`; außerhalb
   des Bereichs konstant), danach liegt die Wahrscheinlichkeit in `[0, 1]`.
3. Alarm: `p >= threshold` für eine der gespeicherten Schwellen. Beide
   Modelle und alle drei Horizonte werden getrennt ausgewiesen.

## Herkunft und Prüfung

Die Gewichte wurden mit Newell-&-Gjerloev-Onsetlisten (2011) als Labels
trainiert. Die SuperMAG-Nutzungsregeln erlauben keine Weitergabe der Daten
oder abgeleiteter Produkte an Dritte; die Frage der Weitergabe der aus
SuperMAG-Labels abgeleiteten Gewichte ist deshalb vor einer weiteren
Verwendung zu prüfen. SuperMAG liefert keine Echtzeitdaten und wird von dieser
App zur Laufzeit nicht abgefragt.

Die Port-Parität zur Python-Referenz prüft `tests/substorm-onset.test.ts`
gegen `tests/fixtures/substormOnsetGolden.json`; Größen und
SHA-256-Prüfsummen der Booster stehen in `live_models.json["files"]`. Der
Test prüft außerdem, dass die Schwellen in `live_models.json` mit denen der
Kalibrierfenster-Kennzahlen in `public/data/onset-holdout.json` übereinstimmen
und dass ECE, maximale Abweichung und Tail-Abweichung aus den gespeicherten
Reliabilitäts-Bins folgen. `tests/substorm-onset-archive.test.ts` prüft
Archivformat, Deduplizierung, Serien/Lücken, Kurzfassung, Monitoring und die
AL-Auswertung (keine SuperMAG-Daten, keine Rohdaten im Archiv).
Kalibrierfenster, Kalibrierung, Archiv und AL-Prüfung sind in `VALIDATION.md`
dokumentiert.
