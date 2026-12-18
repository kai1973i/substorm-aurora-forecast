# Substurm-Vorhersage für Polarlicht

Next.js-App mit einem deterministischen Physikmodell (WINDMI) und einem probabilistischen
Modell (logistische Regression) für Substurm-Onsets aus Solarwind-Daten.

**Kein operationeller Warndienst.** Die App ist eine Forschungs- und Demonstrationsanwendung.

## Starten

```bash
npm install
npm run dev        # http://localhost:3000
npm run build && npm run start
```

Die App läuft auch als statische Seite auf GitHub Pages:
https://kai1973i.github.io/substorm-aurora-forecast/

## Projektprüfung

Lokale Verifikation mit Tests, Typecheck, Build und GEM-Reproduktion:

```bash
npm run verify
GITHUB_PAGES=true NEXT_PUBLIC_BASE_PATH=/substorm-aurora-forecast npm run build
```

Geprüft am 18.12.2026:

- `npm ci` installiert die festgeschriebenen Abhängigkeiten ohne bekannte Sicherheitslücken.
- `npm run build` kompiliert die App erfolgreich und erzeugt die statischen Routen `/` und
  `/_not-found`.
- Der GitHub-Pages-Export mit `GITHUB_PAGES=true` und dem Repository-Basispfad kompiliert
  ebenfalls erfolgreich.
- `npm run verify:gem` reproduziert das GEM-Fenster 3.–7. Oktober 2000: 1 440 5-Minutenpunkte,
  ARV 0,484, Korrelation 0,764 und RMSE 223,7 nT.
- Die öffentlichen NOAA-SWPC-Live-Endpunkte sind erreichbar; am Prüfzeitpunkt wurden 3 072
  Magnetfeld- und 3 018 Plasmadatensätze geliefert.
- Die Quellen enthalten keine markierten `TODO`-/`FIXME`-Stellen.

## GitHub Pages (CI/CD)

Der Workflow `.github/workflows/deploy.yml` baut die App bei jedem Push auf `main` als
statische Seite (`output: "export"`, `basePath` = Repository-Name) und veröffentlicht sie
über GitHub Pages. Die Live-Daten holt der Browser direkt von NOAA SWPC sowie für die
Magnetometer von FMI und USGS (alle mit CORS); die GEM-Reproduktion wird im Browser aus den
mitgelieferten OMNI-Daten berechnet. `.github/workflows/ci.yml` führt Tests, Typecheck,
GEM-Verifikation und Build bei Pull Requests und Pushes auf `main` aus.

## Was die App zeigt

1. **Live-Vorhersage** (clientseitig, NOAA SWPC): NOAA-SWPC-Echtzeitdaten von DSCOVR/ACE (L1).
   - Klarer **Substurm-Ausblick** mit Wahrscheinlichkeit für das 60-Minuten-Fenster nach Ankunft
     des aktuellen Sonnenwinds an der Erde, Ankunftszeit und Prognosefenster in UTC.
   - WINDMI-Modell-AL (Aktuell, Minimum, erkannte Onsets) und Laufzeit L1 → Erde.
   - Polarlicht-Oval (Breite MLAT und MLT) aus dem Modell-AL mit dem Feldstein-Starkov-Modell
     (Starkov 1994a; Sigernes et al. 2011), für die erwartete Erdezeit (L1-Laufzeit berücksichtigt).
   - Diagramm Bz und Modell-AL der letzten ~7 h, automatisches Aktualisieren alle 2 min und
     Datenqualität (Quellenalter, erwartete/empfangene/aufgefüllte 5-Minuten-Werte).
2. **Live-Magnetometer** (clientseitig, FMI und USGS): 1-Minuten-X-Werte aus Finnland
   (FMI Open Data WFS, CC BY 4.0) und Alaska (USGS Geomagnetism Web Service, Public Domain),
   2-Stunden-Kurven mit Stationsauswahl, ΔX gegen den Median der ersten 10 Minuten,
   Stationsabdeckung, regionale Mediane und 10/30/60-Minuten-Trends. Automatische Aktualisierung
   alle 2 Minuten. Reine Anzeige; nicht Teil des Modells.
   Quellenprüfung in [VALIDATION.md](VALIDATION.md).
3. **GEM-Reproduktion 3.–7. Oktober 2000** (clientseitig): WINDMI mit nominellen Parametern
   (Mays et al. 2009) und gleichgerichteter v·Bs-Kopplung gegen beobachtetes AL (OMNI 5-min).
   Angepasst wurde nichts. Gemessen: ARV 0,484, Korrelation 0,764, RMSE 223,7 nT (gesamt);
   veröffentlichte Referenz für diesen Sturm: ARV 0,78 (Nominellwerte) bzw. 0,58 (optimiert),
   Horton et al. (2005). λ_AL = 3275 A/nT (Spencer et al. 2009).
4. **Prüfung der Live-Vorhersage 2002–2004** (siehe [VALIDATION.md](VALIDATION.md)): Rücktest der
   Wahrscheinlichkeitsvorhersage auf OMNI-5-min-Daten gegen AL-Onsets (Newell & Gjerloev-Kriterien)
   und die offizielle SML-Onset-Liste von SuperMAG. Bei Schwelle 0,5 (2002–2004): 34,0 % der
   AL-Onsets und 34,1 % der SML-Onsets mit mindestens einem Alarm in den 60 min davor erkannt;
   Fehlalarmquote 2,66 % (AL) bzw. 2,50 % (SML) der 5-min-Schritte; Median-Vorlaufzeit 56 min.
   Bei Schwelle 0,3: 61,8 % (AL) bzw. 60,5 % (SML) erkannt, aber mehr Fehlalarme.
   Eine auf SML-Onsets trainierte Modellvariante hat dieselbe Rangordnungsgüte (AUC 0,818 gegen AL,
   0,803 gegen SML); bei gleichem Alarmvolumen sind beide Modelle praktisch gleich.
5. **Abgleich des Polarlicht-Ovals mit NOAA OVATION** (siehe [VALIDATION.md](VALIDATION.md)):
   Live-Stichprobe am 18.12.2026 bei ruhiger Aktivität (|AL| 57 nT). Bei Schwelle 10 % liegt die
   äquatorwärtige OVATION-Grenze im Mittel 4,5° weiter äquatorwärts als das Modell, die polwärtige
   Grenze passt besser (mittlere Abweichung −0,9°); OVATION ist 3,6° breiter. Bei 20 % stimmen die Nachtgrenzen
   auf etwa 1° überein, bei 5 % ist OVATION 8,4° breiter. Das Ergebnis hängt stark von der
   Wahrscheinlichkeitsschwelle ab.
6. **Abgleich des Polarlicht-Ovals mit Satellitengrenzen** (siehe [VALIDATION.md](VALIDATION.md)):
   an 7 ausgewählten Tagen aus 2000–2002 (3 Sturmtage, 3 ruhige Tage, GEM-Referenztag 3.10.2000)
   gegen IMAGE-FUV-WIC-Grenzen (Version 2), 3 167 Zeitpunkte und 29 904 MLT-Sektoren. Satellit und
   Modell werden in CGM verglichen; die WIC-Grenzen werden von AACGM nach CGM umgerechnet. Die
   Korrektur ändert die Abweichungen um höchstens 0,2°. Die polwärtige Grenze passt gut
   (Abweichung +0,7°, MAE 3,1°). Die äquatorwärtige WIC-Grenze liegt im Mittel 5,3° weiter
   äquatorwärts (aktiv 6,9°, ruhig 3,2°); die Richtung ist an allen 7 Tagen gleich. Das WIC-Oval
   ist 6,0° breiter (11,6° gegenüber 5,6°). WIC ist eine Luminiszenzgrenze und schließt diffuses
   Polarlicht ein. Gegen die Modellgrenze des diffusen Polarlichts (Feldstein-Starkov, m = 2)
   sinkt die äquatorwärtige Abweichung von −5,3° auf −1,7° (MAE 5,6° auf 3,0°); an ruhigen Tagen
   passt sie fast genau, an Sturmtagen bleibt ein Rest von 1,8° bis 4,4°.
7. **Methodik, Grenzen, Quellen** mit Links zu den Studien und Datensätzen.
8. **Standortansicht** mit NOAA-OVATION-Wahrscheinlichkeit am nächstgelegenen Rasterpunkt,
   regionalem OVATION-Rasterausschnitt und grober Sonnenhöhe zum Prognosezeitpunkt. Koordinaten
   werden manuell eingegeben und lokal im Browser gespeichert; kein Geolocation-Zugriff.
9. **Prognoseverlauf** im Browser (maximal 500 Zeitfenster) mit freiwilliger Rückmeldung, ob ein
   Onset beobachtet wurde. Brier-Score und Reliability-Diagramm samt Wilson-95-%-Intervallen
   beruhen dabei ausschließlich auf den lokalen, unbestätigten Rückmeldungen.
10. **Modellvergleich** mit archivierten Offline-Ergebnissen für AL-/SML-Training und
    SuperMAG-Varianten. Die Live-Prognose bleibt beim bisherigen Solarwind-Modell.

Die Prognosehistorie speichert nur Zeitpunkt, Wahrscheinlichkeit und optionale Rückmeldung im
Browser-`localStorage`; es gibt keinen Upload oder serverseitigen Speicher. Zeitfenster ohne
eindeutige Rückmeldung gehen nicht in die lokale Kalibrierung ein.

## Rechenkern

- `src/lib/windmi.ts`: 8 gekoppelte nichtlineare ODEs (Horton & Doxas 1996; Horton et al. 2018,
  Gl. 1–8), Runge-Kutta 4. Ordnung mit 5-s-Schritt, nominelle Parameter nach Mays et al. (2009)
  Tabelle 1. Ausgaben: AL = −I₁/λ_AL, Dst über die Dessler-Parker-Sckopke-Beziehung.
  Kopplungen: gleichgerichtetes v·Bs (WINDMI-Eingang) und Newell-Reconnectionsrate
  dΦ_MP/dt = v^(4/3)·B_T^(2/3)·sin^(8/3)(θ/2) (Newell et al. 2007/2008).
- `src/lib/probabilistic.ts`: Merkmale und Vorhersage mit `src/lib/probabilistic-model.json`.
  Training: 2001 (OMNI 5-min, Onsets aus 1-min-AL nach Newell & Gjerloev 2011), zeitgetrennte
  Prüfung: 2002. Testwerte: ROC-AUC 0,829, Brier 0,102, TSS 0,159 bei Schwelle 0,5
  (Basisrate 14,9 %).
- `src/lib/auroral-oval.ts`: Feldstein-Starkov-Oval (Starkov 1994a; Koeffizienten aus Sigernes
  et al. 2011, Anhang A). Eingabe ist |AL| (auf 18–650 nT begrenzt), Ausgabe sind polwärtige und
  äquatorwärtige Grenze sowie die Grenze des diffusen Polarlichts über MLT. Anzeige in
  `src/components/AuroralOvalChart.tsx`.
- `src/lib/gem.ts`: liest `public/data/gem-2000-10.json` (statisch eingebunden) und berechnet
  die Reproduktion im Browser.
- `src/lib/live.ts`: holt und verschmilzt die SWPC-Dateien im Browser, bildet 5-Minuten-Mittel,
  führt WINDMI und das Wahrscheinlichkeitsmodell aus. Cache 45 s.
- `src/lib/magnetometer.ts`: holt FMI-WFS- und USGS-Magnetometerdaten im Browser, bildet ΔX,
  Stationsabdeckung, 10/30/60-Minuten-Änderungen und robuste Netz-Mediane. Anzeige in
  `src/components/LiveMagnetometers.tsx` (Aktualisierung alle 2 Minuten). Die Daten sind
  vorläufig und fließen nicht in das Prognosemodell ein.
- `src/lib/local-visibility.ts`: validiert manuelle geografische Koordinaten, liest die
  NOAA-OVATION-Rasterwahrscheinlichkeit am nächsten Rasterpunkt und berechnet eine grobe
  Sonnenhöhe. Standort und Daten werden im Browser verarbeitet.
- `src/lib/forecast-history.ts`: speichert Prognosen und freiwillige Ergebnisse lokal,
  dedupliziert Zeitfenster und berechnet Brier-Score, Reliability-Bins und Wilson-Intervalle.
- `scripts/validate-live.mjs`: Rücktest der Live-Vorhersage auf OMNI-5-min (2002–2004) gegen AL- und
  SML-Onsets; Ausgabe `public/data/validation-live.json` mit 10 Reliability-Bins und
  Wilson-95-%-Intervallen je Prüfzeitraum, Bericht `VALIDATION.md`. Zur Regeneration werden die
  historischen OMNI- und Onset-Dateien benötigt.
- `scripts/compare-sml-al.mjs`: trainiert die SML-Onset-Variante auf 2001 und vergleicht sie mit dem
  AL-Modell auf 2002–2004; Ausgabe `public/data/validation-sml-model.json` und
  `src/lib/probabilistic-model-sml.json` (nicht in der App verwendet).
- `scripts/fetch-supermag.mjs` (Phase 0): lädt SuperMAG-Indizes 2001–2004 (SML, SMU, SME,
  SMLmlt, SMUmlt, Stationsanzahl, SMLr/SMLrmlt und SMUr/SMUrmlt mit 24 MLT-Sektoren) über die
  SuperMAG-Web-Service-API und aggregiert sie lokal und kausal auf 5-Minuten-Werte
  (`/tmp/omni/supermag_5min_YYYY.csv`). Optional ist ein Jahresbereich als drittes Argument
  möglich, z. B. `2001-2018`. Wegen der SuperMAG Rules of the Road werden diese Daten nicht ins
  Repository übernommen.
- `scripts/compare-supermag.mts` (Phase 1): trainiert die Varianten A (Solarwind), B (+SML/SMU/SME),
  C (+MLT-Sektoren) und D (+WINDMI-Abweichung) auf 2001 und vergleicht sie auf 2002–2004 gegen
  AL- und SML-Onsets; Ausgabe `public/data/validation-supermag.json`. Die öffentliche JSON enthält
  nur aggregierte Kennzahlen; die Gewichte liegen lokal unter `/tmp/omni/supermag-models.json`.
  Ergebnis: kleiner Gewinn bei gleichem Alarmvolumen (etwas weniger Fehlalarm-Episoden, AUC
  +0,001–0,004); das Live-Modell bleibt unverändert. Details in VALIDATION.md.
- `scripts/compare-supermag-phase2.mts` (Phase 2): Training 2001–2013, Validierung 2014–2015
  (nur Schwellenwahl), Test 2016–2018 (out of sample), gleiche Varianten A–D; Ausgabe
  `public/data/validation-supermag-phase2.json`. Die Phase-2-Gewichte liegen lokal unter
  `/tmp/omni/supermag-phase2-models.json`. Ergebnis: Der kleine Gewinn bleibt in der
  Gesamtauswertung erhalten (Test, gleiches Alarmvolumen: Treffer AL 31,67 % → 32,44–32,84 %,
  SML 29,33 % → 30,18–30,58 %; etwas weniger Fehlalarm-Episoden pro Tag). C und D sind am besten,
  die Einzeljahre schwanken aber. Nicht in der Live-App aktiv.
- `scripts/check-oval-ovation.mjs`: vergleicht das Live-Oval aus `getLiveForecast`
  (`src/lib/live.ts`) mit NOAA OVATION (Wahrscheinlichkeitsraster, 1° geografisch). Ausgabe
  `public/data/validation-oval-live.json`, Bericht in [VALIDATION.md](VALIDATION.md).
- `scripts/check-oval-satellite.mts`: vergleicht das Oval (WINDMI-AL, 7 h Vorgeschichte) an
  7 ausgewählten Tagen 2000–2002 mit Auroralgrenzen aus IMAGE FUV WIC (Version 2) in CGM; Ausgabe
  `public/data/validation-oval-satellite.json` (mit Vergleich zur Modellgrenze des diffusen
  Polarlichts, Ergebnissen je Tag und AACGM-Baseline), Bericht in [VALIDATION.md](VALIDATION.md).
- `scripts/convert-oval-satellite-coords.mjs`: rechnet die WIC-Grenzen von AACGM nach CGM um
  (AACGM-v2, IGRF-14); Ausgabe `public/data/validation-oval-satellite-cgm.json`. Die
  Stichprobe, Download- und Parse-Helfer für WIC und OMNI teilen sich beide Satellitenskripte in
  `scripts/lib/oval-satellite-data.mjs`.

## Training und Daten neu erzeugen

OMNI-Daten von NASA CDAWeb HAPI (Beispiel 2001; für 2002–2004 analog mit `omni_YYYY.csv`):

```bash
mkdir -p /tmp/omni && cd /tmp/omni
curl -sS "https://cdaweb.gsfc.nasa.gov/hapi/data?id=OMNI_HRO_1MIN&time.min=2001-01-01T00:00:00Z&time.max=2001-12-31T23:59:00Z&parameters=AL_INDEX" -o al1m_2001.csv
curl -sS "https://cdaweb.gsfc.nasa.gov/hapi/data?id=OMNI_HRO_5MIN&time.min=2001-01-01T00:00:00Z&time.max=2001-12-31T23:55:00Z&parameters=BY_GSM,BZ_GSM,flow_speed,Vx,proton_density,T,AL_INDEX" -o omni_2001.csv
cd -
node scripts/train-probabilistic.mjs /tmp/omni
node --experimental-strip-types scripts/gem-metrics.mts
```

Für den Rücktest zusätzlich AL 2003–2004 und die SML-Onset-Liste von SuperMAG (Listentyp `newell`):

```bash
for y in 2003 2004; do
  curl -sS "https://cdaweb.gsfc.nasa.gov/hapi/data?id=OMNI_HRO_1MIN&time.min=${y}-01-01T00:00:00Z&time.max=${y}-12-31T23:59:00Z&parameters=AL_INDEX" -o /tmp/omni/al1m_${y}.csv
done
for y in 2001 2002 2003 2004; do
  y2=$((y+1))
  curl -sS "https://supermag.jhuapl.edu/lib/services/data.php?service=substorms&downloadtype=substorm_list&user=guest&fmt=ascii&start=${y}-01-01T00:00:00Z&end=${y2}-01-01T00:00:00Z&list=newell" -o /tmp/omni/sml_newell_${y}.txt
done
node scripts/validate-live.mjs /tmp/omni
node scripts/compare-sml-al.mjs /tmp/omni
```

Phase 0/1 (SuperMAG-Magnetometer, nur lokal):

```bash
node scripts/fetch-supermag.mjs /tmp/omni
node --experimental-strip-types scripts/compare-supermag.mts /tmp/omni
```

Für Phase 1 werden zusätzlich `omni_YYYY.csv`, `al1m_YYYY.csv` und `sml_newell_YYYY.txt` für
2001–2004 in `/tmp/omni` benötigt (Befehle oben). Der Download der SuperMAG-Indizes dauert etwa
5 Minuten. Standard-Logon ist das öffentliche Beispiel `superhapi`; mit eigener SuperMAG-Kennung:
`SUPERMAG_LOGON=... node scripts/fetch-supermag.mjs /tmp/omni`.

Phase 2 (mehrjährig, 2001–2018):

```bash
# zusätzlich OMNI 2001-2018 und SuperMAG-Onset-Listen 2001-2018 nach /tmp/omni laden
node scripts/fetch-supermag.mjs /tmp/omni 2001-2018
node --experimental-strip-types scripts/compare-supermag-phase2.mts /tmp/omni
```

Der SuperMAG-Download für 2005–2018 dauert etwa 15–20 Minuten; das Skript lädt die Jahre
nacheinander. Der Vergleichslauf dauert etwa 10–11 Minuten. Standard-Logon ist `superhapi` (öffentliches Beispiel); mit
eigener Kennung: `SUPERMAG_LOGON=... node scripts/fetch-supermag.mjs /tmp/omni 2001-2018`.

Die GEM-Datei `public/data/gem-2000-10.json` enthält 5-Minuten-Mittel von OMNI 1-min
(3.–7. Oktober 2000) mit den Spalten `by, bz, v, vx, n, T, al, symh`.

Der Satelliten-Abgleich wird mit `node --experimental-strip-types scripts/check-oval-satellite.mts`
erzeugt. Das Skript lädt die IMAGE-FUV-WIC-Grenzen und die OMNI-5-min-Daten der 7 Stichprobentage
(plus je 7 h Vorgeschichte) automatisch von den öffentlichen Diensten. Die Stichprobe ist in
`scripts/lib/oval-satellite-data.mjs` festgelegt. Die CGM-Koordinatentabelle wird vorher mit
`node scripts/convert-oval-satellite-coords.mjs` erzeugt (benötigt `gcc` und `tar`).

## Grenzen

- Modelle sind probabilistisch bzw. stark vereinfacht; keine Garantie für einzelne Substürme.
- Der Substurm-Ausblick nennt ein 60-Minuten-Fenster nach Ankunft des Sonnenwinds, keinen genauen
  Onset-Zeitpunkt. Ein Teil der Substürme ist intern ausgelöst (Horton et al. 2003: ca. 40 %).
- WINDMI trifft beobachtete Onsets nur zu etwa 32 % (Adhya et al. 2025) und unterschätzt
  starke AL-Spitzen.
- Onset-Listen verschiedener Verfahren stimmen oft zu weniger als 50 % überein (Lao et al. 2024).
- Das Statistikmodell ist nur auf 2001 mit AL-Onsets trainiert. Geprüft wurde es auf 2002–2004
  gegen AL- und SML-Onsets (siehe VALIDATION.md). Bei Schwelle 0,5 werden nur etwa 34 % der
  Onsets erkannt; niedrigere Schwellen erhöhen die Trefferquote, aber auch die Fehlalarme.
  Ein auch auf SML-Onsets trainiertes Modell hat dieselbe Rangordnungsgüte (AUC 0,818/0,803).
  Der Offline-Test mit SuperMAG-Magnetometerdaten (Phase 1) verbessert die AUC nur um 0,001–0,004
  und senkt bei gleichem Alarmvolumen die Fehlalarm-Episoden pro Tag leicht (z. B. AL 0,313 →
  0,273–0,282). Mit mehrjährigem Training (Phase 2, Training 2001–2013, Test 2016–2018) bleibt
  dieser kleine Gewinn in der Gesamtauswertung erhalten (AL-Treffer 31,67 % → 32,44–32,84 %,
  SML 29,33 % → 30,18–30,58 % bei gleichem Alarmvolumen), schwankt aber in Einzeljahren. Er ist
  nicht in der Live-App aktiv; SuperMAG liefert keine Echtzeitdaten.
- Die Live-Magnetometer (FMI, USGS) sind vorläufig und nur eine Anzeige der lokalen magnetischen
  Unruhe (ΔX). Sie sind kein Onset-Nachweis und nicht im Modell. Die Abdeckung ist auf Finnland
  und Alaska begrenzt.
- Das Polarlicht-Oval (Breite/MLT) ist eine statistische Klimatologie für die Nordhalbkugel,
  gesteuert vom WINDMI-Modell-AL (nicht beobachtetem AL) und begrenzt auf 18–650 nT. Es wurde in
  einer Live-Stichprobe gegen NOAA OVATION und an sieben Tagen (2000–2002) gegen IMAGE-FUV-WIC-
  Satellitengrenzen geprüft (siehe VALIDATION.md). Eine Langzeitvalidierung fehlt. Es sagt nichts
  über lokale Sichtbarkeit (Wolken, Tageslicht).
