# Substurm-Onset-Modellgewichte (Phase 4, eingefroren)

Dieses Verzeichnis enthält die trainierten Modellgewichte und Metadaten des
eigenen Substurm-Onset-Modells aus dem Projekt `substorm-onset-forecast`
(Phase 4, Live-Modelle): 64 Features, LightGBM/XGBoost und die Horizonte
15/30/60 min.

Die Dateien liegen unter `public/models/substorm-onset/`, damit der
Next.js-Build für GitHub Pages sie als statische Dateien übernimmt. Der Browser
lädt sie zur Laufzeit unter `<basePath>/models/substorm-onset/`
(`loadSubstormOnsetModels` in `src/lib/substorm-onset-models.ts`, Kachel
`src/components/OnsetCard.tsx`, Koordination `src/components/OnsetLiveSection.tsx`,
Status und Quellenpolitik in `src/lib/substorm-onset.ts`, Feature-Pipeline in
`src/lib/substorm-onset-features.ts`). Die Kachel ist ein eigenes, von der
logistischen Regression (60 min) getrenntes Modell. Die Gewichte wurden mit
SuperMAG-Onsetlisten trainiert; die SuperMAG-Nutzungsregeln sind zu beachten
(siehe unten).

## Dateien

| Datei | Inhalt |
| --- | --- |
| `lightgbm_h15.txt`, `lightgbm_h30.txt`, `lightgbm_h60.txt` | LightGBM-Booster (Textmodell, je ein Horizont) |
| `xgboost_h15.json`, `xgboost_h30.json`, `xgboost_h60.json` | XGBoost-Booster (JSON, je ein Horizont) |
| `live_models.json` | Metadaten: Feature-Reihenfolge, Kalibratoren, Schwellen, Hashes, Feature-Vertrag |

Die Datei `live_models.json` ist ein bereinigtes `live_models.json` im
ursprünglichen Schema (ohne lokale Pfade und ohne SuperMAG-Rohdaten). Der
Parser in `src/lib/substorm-onset-models.ts` prüft Feature-Vertrag,
Modellnamen und Kalibratoren. Die Größen und SHA-256-Prüfsummen der sechs
Booster stehen in `live_models.json["files"]` und werden von
`tests/substorm-onset.test.ts` geprüft.

Die aggregierten Holdout- und Kalibrierkennzahlen der Kachel (TSS, HSS,
PR-AUC, Brier, ECE, Reliabilitäts-Bins, Betriebspunkte) stehen außerhalb
dieses Verzeichnisses in `public/data/onset-holdout.json`. Sie wurden aus der
einmaligen eingefrorenen Phase-3-Holdout-Auswertung des Quellprojekts
übernommen (Holdout 2024-01-01 bis 2026-10-31, Labels nur Newell & Gjerloev
2011), enthalten keine Rohdaten und werden für diese App nicht neu berechnet.
Die Schwellen stimmen mit `live_models.json` überein.

## Modell

- Zwei Modellfamilien (LightGBM, XGBoost) × drei Horizonte (15, 30, 60 min);
  Ausgabe ist die Wahrscheinlichkeit eines Substurm-Onsets in den nächsten
  `h` Minuten ab Ausgabezeit `t`.
- Labels: ausschließlich Newell & Gjerloev (2011). Forsyth- und
  Ohtani-Gjerloev-Listen wurden weder trainiert noch gemischt.
- Training: Entwicklungsdaten bis exklusiv `2023-12-31T21:00:00Z`; der
  Holdout `2024-01-01` bis `2026-10-31T23:00:00Z` wurde nicht für Training,
  Kalibrierung oder Schwellen verwendet. Die eingefrorene Prüfung gegen
  `phase3_holdout.json` stimmt überein (`matches_frozen_final_model: true`,
  maximale Schwellenabweichung 0.0). In dieser GitHub-App wurde der Holdout
  nicht neu ausgewertet.
- Kalibrierung: `isotonic_linear`, 365 Tage; Schwellen `tss_optimal`,
  `alarm_budget_1pct`, `alarm_budget_5pct` je Modell und Horizont in
  `live_models.json`. Es ist kein operativer Betriebspunkt festgelegt.

## Feature-Vertrag

Die exakte Spaltenreihenfolge steht in `live_models.json["feature_columns"]`
(64 Spalten); alle Booster erwarten diese Reihenfolge und keine andere.

- **Raster:** 1 Minute, UTC. Ausgabezeit `t` nutzt ausschließlich Minuten im
  Fenster `[t - 120 min, t)`. Ein `*_last`-Wert ist der Rohwert der Minute
  `t - 1 min`.
- **Basisvariablen:** `bt`, `bx_gsm`, `by_gsm`, `bz_gsm` (nT), `vx` (km/s,
  GSE; im Live-Betrieb der tatsächliche SWPC-Wert `proton_vx_gse` aus
  `rtsw_wind_1m.json`, Rückfall `-speed` nur bei fehlendem oder ungültigem
  Wert), `speed` (km/s, Betrag für die Kopplungen), `density` (cm⁻³),
  `temperature` (K), `pressure` (nPa).
  `pressure` ist im Training der OMNI-Flussdruck; im Live-Betrieb gilt
  `pressure = 2e-6 * density * speed^2` (nicht der Faktor 1.6726e-6 der
  dynamischen Druckkachel).
- **120-Minuten-Statistik:** je Basisvariable `mean`, `std`, `min`, `max`
  und `last`. Die Statistik nutzt die kausal vorwärts gefüllte Reihe;
  geschlossene Lücken von höchstens 5 Minuten werden gefüllt und maskiert,
  nie rückwärts und nie über längere Lücken. `std` mit `ddof = 1`; mindestens
  60 gültige Minuten (`window_min_valid_fraction = 0.5`). Eine am Rand noch
  offene Lücke wird nicht gefüllt; bei 1–5 fehlenden Minuten am Ende endet
  das Statistikfenster entsprechend früher.
- **Kopplungen:** `newell = speed^(4/3) * bt^(2/3) * sin(theta_c/2)^(8/3)`
  mit `theta_c = atan2(by_gsm, bz_gsm)`;
  `epsilon = 1e7 * 1000 * (1e-9)^2 * (7 * 6371000)^2 * speed * bt^2 *
  sin(theta_c/2)^4` (W); `vbs = speed * max(0, -bz_gsm)`. Für 30/60/120 min
  gilt `int = mean(gültige Punktwerte) * Fenster * 60 s` (mindestens
  `ceil(0.5 * Fenster)` gültige Werte), `cov = gültige Werte / Fenster`.
- **Validierungsanteile:** `imf_valid_frac_120` und
  `plasma_valid_frac_120` zählen Minuten, in denen alle IMF- bzw.
  Plasmafelder gültig sind, geteilt durch 120; `*_filled_frac_120` zählt
  Minuten, in denen mindestens eine Größe der Gruppe gefüllt wurde.
- **Geometrie:** `dipole_tilt_deg` aus Spencer-Deklination und UT
  (Pol `80.65° N`, `-72.68° E`), `ut_sin`/`ut_cos` mit `2π·h/24`,
  `season_sin`/`season_cos` mit `2π·(doy-1+h/24)/365.2422`.
- **Zeitbasis:** Training auf OMNI (Erdzeit/Bow-Shock). Für SWPC-RTSW-Daten
  (L1-Rohzeit) muss zuerst kausal verschoben werden:
  `earth_time = floor_minute(observation_time + 1_410_000 km / speed)`;
  Zeilen mit `speed` außerhalb 150–2200 km/s oder Lag > 180 min entfallen;
  mehrere Zeilen in derselben Erde-Minute werden gemittelt. Nur Zeilen mit
  `earth_time < t` dürfen verwendet werden.
- **Quellenpolitik im Live-Betrieb:** SOLAR-1 primär, ACE nur als Backup,
  nie DSCOVR/IMAP; innerhalb eines Snapshots werden keine Quellen gemischt.
  Gelesen werden nur Zeilen mit `active: true` der gewählten Quelle
  (`buildOnsetLiveData` in `src/lib/substorm-onset.ts`).
- **Ausgabezeit der Kachel:** jüngste Live-Beobachtungsminute (L1) + 1 Minute;
  es wird nie die Browseruhr als Ausgabezeit verwendet. Liegen weniger als 50 %
  Rohabdeckung im 120-Minuten-Fenster oder weniger als 50 % gültige IMF- bzw.
  Plasma-Minuten vor, wird keine Wahrscheinlichkeit ausgegeben. Zusätzlich wird
  keine Wahrscheinlichkeit ausgegeben, wenn die jüngste aktive SWPC-Beobachtung
  mehr als 15 Minuten vor der Abruf-/Anzeigezeit liegt (Status `stale`, „Keine
  Aussage – SWPC-Daten veraltet“; Grenze wie `max_data_age_minutes = 15` im
  Python-Live-Pfad).
- **Verlauf (Archiv und Rückblick):** Standardmäßig zeigt die Verlaufskachel das Archiv der
  tatsächlich ausgegebenen Prognosen (Branch `onset-log`, Datei `onset_history.json`, ca. 32
  Tage, 15-Minuten-Takt; Workflow `.github/workflows/onset-check.yml`; Format und Parser in
  `src/lib/substorm-onset-archive.ts`, Serie in `src/lib/substorm-onset-series.ts`, Kachel in
  `src/components/OnsetHistoryCard.tsx`). Jede Ausgabe enthält nur abgeleitete SWPC-Modellwerte
  (Status, Quelle, Datenalter, Qualitätsgates, sechs Wahrscheinlichkeiten, fünf kompakte
  Eingabewerte) – keine SuperMAG-Daten und keine SWPC-Rohdaten. Lücken bleiben Brüche; die
  Anzeige interpoliert nie. Alternativ bewertet der Rückblick
  (`src/lib/substorm-onset-history.ts`) die letzten 6/12/24 h im 15-Minuten-Raster (24 h = 97
  Punkte) rückblickend aus den aktuellen SWPC-Rohdaten: kausaler Shift, 64 Features je
  Ausgabezeit, gleiche Mindestgrenzen und eingefrorene Kalibratoren; fehlende Fenster bleiben
  `null` (nie 0); der letzte Punkt entspricht der Kachel. Keine neue Eichung; SWPC liefert
  etwa 24 h der aktiven Quelle, daher fehlen am Fensteranfang meist die ersten ~2 h. Bei
  veralteten Live-Daten bleibt nur das Archiv sichtbar (mit Warnhinweis).
- **AL-Prüfung und Monitoring:** Der Workflow wertet das Archiv täglich gegen AL-Onsets aus
  OMNI 1-min aus (`src/lib/substorm-onset-verification.ts`; Newell & Gjerloev 2011; Labels im
  Fenster [Ausgabezeit, Ausgabezeit + Horizont), Abdeckung bis +30 min). OMNI ist verzögert;
  anfangs erscheinen keine Kennzahlen. Die App liest nur `public/data/onset-verification.json`.
  Die Detailprüfung (`src/lib/substorm-onset-monitoring.ts`) umfasst Archivabdeckung,
  Quellenwechsel, Revisionen zwischen Archiv und Rückblick, Kalibrierstützstellen-Bereich,
  Eingabe-Plausibilität und Aktivitäts-Terzile. Sie ist keine vollständige Eingabe-Drift-
  Analyse (Trainings-Quantile je Feature fehlen) und keine neue Holdout-Auswertung. Die App
  fragt zur Laufzeit nie SuperMAG ab.

## Ausgabe und Kalibrierung

1. Roher Logit/Margin: LightGBM `raw_score=True`, XGBoost
   `output_margin=True`.
2. Kalibrierung: stückweise lineare Interpolation der Arrays
   `calibrator.scores` → `calibrator.fitted` (wie `numpy.interp`; außerhalb
   des Bereichs konstant), danach liegt die Wahrscheinlichkeit in `[0, 1]`.
3. Alarm: `p >= threshold` für eine der gespeicherten Schwellen. Beide
   Modelle und alle drei Horizonte werden getrennt ausgewiesen.

## Herkunft und Prüfung

Die Gewichte stammen aus dem eingefrorenen Phase-4-Lauf (`train-live-models`,
Refit nur auf Entwicklungsdaten) des Projekts `substorm-onset-forecast`. Sie
wurden mit SuperMAG-Onsetlisten (Newell & Gjerloev, 2011) als Labels
trainiert. Die SuperMAG-Nutzungsregeln erlauben keine Weitergabe der Daten
oder abgeleiteter Produkte an Dritte; die Frage der Weitergabe der aus
SuperMAG-Labels abgeleiteten Gewichte ist deshalb vor einer weiteren
Verwendung zu prüfen. SuperMAG liefert keine Echtzeitdaten und wird von dieser
App zur Laufzeit nicht abgefragt.

Die Port-Parität zur Python-Referenz prüft `tests/substorm-onset.test.ts`
gegen `tests/fixtures/substormOnsetGolden.json`; Größen und
SHA-256-Prüfsummen der Booster stehen in `live_models.json["files"]`. Der
Test prüft außerdem, dass die Schwellen in `live_models.json` mit denen der
Holdout-Kennzahlen in `public/data/onset-holdout.json` übereinstimmen und
dass ECE, maximale Abweichung und Tail-Abweichung aus den gespeicherten
Reliabilitäts-Bins folgen. `tests/substorm-onset-archive.test.ts` prüft
Archivformat, Deduplizierung, Serien/Lücken, Kurzfassung, Monitoring und die
AL-Auswertung (keine SuperMAG-Daten, keine Rohdaten im Archiv).
Holdout-Kennzahlen, Kalibrierung, Archiv und AL-Prüfung sind in `VALIDATION.md`
dokumentiert.
