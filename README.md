# Substurm-Vorhersage für Polarlicht

Next.js-App mit einem deterministischen Physikmodell (WINDMI), einem probabilistischen
Modell (logistische Regression) und einem eingefrorenen v5-Modell (LightGBM + XGBoost)
für Substurm-Onsets aus Solarwind-Daten.

**Kein operationeller Warndienst.** Die App ist eine Forschungs- und Demonstrationsanwendung.

## Starten

```bash
npm install
npm run dev        # http://localhost:3000
npm run build && npm run start
```

Die App läuft auch als statische Seite auf GitHub Pages:
https://kai1973i.github.io/substorm-aurora-forecast/

## GitHub Pages (CI/CD)

Der Workflow `.github/workflows/deploy.yml` baut die App bei jedem Push auf `main` als
statische Seite (`output: "export"`, `basePath` = Repository-Name) und veröffentlicht sie
über GitHub Pages. Vor dem Build erhöht er die Version automatisch nach dem Aufwand des Pushs
und committet `package.json` und `package-lock.json` zurück auf `main` (siehe „Installation als
PWA“); manuelle Starts (`workflow_dispatch`) nutzen die vorhandene Version. Die Live-Daten holt
der Browser direkt von NOAA SWPC, FMI, USGS, INTERMAGNET
(BGS GIN) und Open-Meteo (alle mit CORS); die GEM-Reproduktion wird im Browser aus den
mitgelieferten OMNI-Daten berechnet. Die sechs Booster und das Manifest der Onset-Kachel
liegen unter `public/models/substorm-onset/` (zusammen etwa 16,8 MB) und werden zur Laufzeit
aus demselben Verzeichnis geladen (Pfad inklusive `basePath`). Die aggregierten Holdout- und
Kalibrierfenster-Kennzahlen der Kachel stehen unter `public/data/onset-holdout.json` (Dateiname historisch, ohne Rohdaten; Testfenster 2026-11 bis 2027-10 gesperrt).
Die Ortssuche lädt `public/data/places.json` (GeoNames-Auszug, CC BY 4.0) erst beim ersten
Suchen; die Datei liegt vollständig in der gebauten Seite (ca. 1,57 MB gzip).

Ein zweiter Workflow `.github/workflows/live-check.yml` protokolliert die Live-Vorhersage
alle 15 Minuten auf dem Branch `live-log` und wertet sie täglich gegen AL-Onsets aus (siehe
„Operative Prüfung“ in [VALIDATION.md](VALIDATION.md)).

Ein dritter Workflow `.github/workflows/onset-check.yml` protokolliert die Onset-Kachel etwa
alle 15 Minuten auf dem Branch `onset-log` (`onset_history.json`, ca. 32 Tage Aufbewahrung) und
wertet das Archiv täglich gegen AL-Onsets aus OMNI 1-min aus. Die App liest das öffentliche
Archiv standardmäßig von
`https://raw.githubusercontent.com/kai1973i/substorm-aurora-forecast/onset-log/onset_history.json`
und die tägliche Auswertung aus `public/data/onset-verification.json`. Das Archiv enthält nur
abgeleitete SWPC-Modellwerte (Status, Quelle, Datenalter, Qualitätsgates, sechs
Wahrscheinlichkeiten, fünf kompakte Eingabewerte) – keine SuperMAG-Daten und keine
SWPC-Rohdaten; SuperMAG wird zur Laufzeit nie abgefragt. Für lokale Vorschauen lassen sich die
URLs per `NEXT_PUBLIC_ONSET_ARCHIVE_URL` und `NEXT_PUBLIC_ONSET_VERIFICATION_URL` überschreiben.

## Was die App zeigt

Die Themen sind in Tabs geordnet: Live-Vorhersage, Beispiele, Live-Magnetometer, GEM-Reproduktion
2000, Prüfung, Methodik, Grenzen, Quellen, Datenschutz. Es wird immer nur ein Tab angezeigt. Die Live-Vorhersage
ist noch einmal in vier Untertabs gegliedert, damit die wichtigsten Karten schnell sichtbar sind:
**Übersicht** (Schnellstatus, Hauptmodell und Polarlicht-Oval mit aktueller UTC-Zeit), **Vor Ort**
(lokale Sichtbarkeit, gespeicherte Orte, Himmelsrichtung, Fotografie-Fenster, Belichtungsrechner),
**Einstellungen** (Beobachtungsalarm, Bz-Vorwarnung, Systemhinweis, Alarmtest,
Wahrscheinlichkeitsschwelle und Standortübersicht mit Wechsel zu „Vor Ort“) und **Daten & Modelle**
(WINDMI, Solarwind, Diagramm, Drivers, zweites Modell, Modellstand). Die Übersicht zeigt nur
Status, Prognose und ausgelöste Hinweise; die beiden Statusanzeigen für Beobachtungsalarm und
Bz-Vorwarnung stehen in der Outdoor-Leiste unten (ein- und ausblendbar), die Schalter unter
„Einstellungen“. Die Aktualisierungsleiste bleibt in allen Untertabs oben.
Auf schmalen Bildschirmen (bis 640 px) bleibt „Live-Vorhersage“ als einziger fester Haupt-Tab
sichtbar. Links davor steht ein Menü-Symbol (Material Icons, Apache 2.0, als Inline-SVG), das
die übrigen acht Bereiche in einem Dialog öffnet und geöffnet zum Schließen-Symbol wird. Bei
einem aktiven Menü-Bereich ist das Symbol hervorgehoben; den aktiven Bereich nennt der
zugängliche Name des Knopfs. Ab 641 px bleibt die gewohnte Tab-Leiste mit allen neun Tabs.

1. **Live-Vorhersage** (clientseitig, NOAA SWPC): NOAA-SWPC-Echtzeitdaten von DSCOVR/ACE (L1).
   - **Schnellstatus „Jetzt beobachten?“** oben im Untertab „Übersicht“: große Antwort („Jetzt
     beobachten“, „Bereit halten“, „Kein gutes Fenster“, „Keine Aussage“), 60-Minuten-
     Wahrscheinlichkeit des Modells 3.0.0 mit Alarmstatus gegen die gewählte Schwelle, Tendenz
     (aktueller Modellwert gegen denselben Modellwert auf Daten von vor 60 Minuten; ±2 %-Punkte
     gelten als stabil), Dunkelheit (Sonne unter −6°), aktuelle Bewölkung von Open-Meteo (ab
     80 % verdeckt) und Datenalter. Er nutzt den gewählten Ort (gespeicherte Orte oder Standort
     aus „Lokale Sichtbarkeit“). Standortabfrage und Standortwechsel liegen im Untertab „Vor
     Ort“, die Alarm- und Schwelleneinstellungen unter „Einstellungen“. Fehlende Werte,
     ungültige Koordinaten oder Solarwind-Daten älter als 15 Minuten ergeben nie „Jetzt
     beobachten“. Zusätzlich zeigt er
     die Lage des Standorts zum Oval als Klartext (Hauptoval, Übergang, außerhalb,
     polwärts, Südhalbkugel ohne Aussage) und die nächste klare, dunkle Lücke der nächsten
     48 h aus den vorhandenen Open-Meteo-Stundenwerten (Sonne unter −18°, Wolken ≤ 50 %,
     trocken; „lädt“, „keine Lücke“, „nicht dunkel“ oder „nicht verfügbar“). Die Oval-Schwelle
     (Näherung, auch in der Oval-Karte) sucht rückwärts im Feldstein-Starkov-Oval, ab welchem
     |Modell-AL| diffuses Licht und Hauptoval den Ort bei seiner jetzigen MLT erreichen
     (18–650 nT, auf 5 nT gerundet; „schon bei ruhiger Lage“ oder „nicht bis 650 nT“). Kein
     neues Modell, kein Warndienst.
   - **Gespeicherte Orte, Himmelsrichtung und Kompass** (Untertab „Vor Ort“, Ortswechsel auch
     als Chips im Schnellstatus): bis zu 5 benannte Orte mit Koordinaten, Duplikate nach Name
     oder Koordinaten werden mit Meldung abgelehnt. Orte und zuletzt gültige Koordinaten liegen
     nur lokal im Browser (`localStorage`, Schlüssel `substorm-places-v1`). Die Himmelsrichtung
     zum Polarlicht-Oval ist eine Näherung (CGM-Pol 83,71° N, 276,51° O, Bezugsjahr 2025,
     110 km, gerade Peilung, Ovalgrenze nach Feldstein-Starkov in 120 km Höhe): Peilung,
     Himmelsrichtungswort
     und Höhe über dem Horizont; innerhalb des Ovals „Blick nach … oder über den Kopf“, auf der
     Südhalbkugel ohne Oval keine Richtungsangabe. Die Kompasshilfe nutzt
     `webkitCompassHeading` oder den absoluten Geräteausrichtungswinkel, fragt die Berechtigung
     ab und zeigt „X° nach rechts/links“ („Passt“ bei ±15°); ohne Sensor oder Freigabe erscheint
     nach 3 s „Kein Kompasswert empfangen“.
   - **Nacht- und Dunkelheitsfenster (Fotografie-Fenster)** im Untertab „Vor Ort“: bis zu 3
     zusammenhängende Fenster in 48 h aus stündlichen Open-Meteo-Werten. Kriterien:
     astronomisch dunkel (Sonne unter −18°), Bewölkung ≤ 50 %, Regen ≤ 0,1 mm/h, Regenrisiko
     ≤ 50 %. Fehlende Stundenwerte zählen nie als klar oder trocken und unterbrechen das
     Fenster. Pro Fenster: Beginn/Ende in UTC, Dauer, Bewölkungsspanne, Regen, gefühlte
     Temperatur, Wind, Mondphase, Mondhöhe, Mondbeleuchtung und ein Hinweis bei hellem Mond
     (über dem Horizont und ≥ 50 % beleuchtet); der Mond schließt nicht aus. Dämmerung
     (Sonne −18° bis −6°) in 5-Minuten-Schritten. Der Schnellstatus nutzt weiter −6°, die
     Fenster −18°. Keine Sichtgarantie.
   - **Belichtungsrechner für Polarlichtfotos** im Untertab „Vor Ort“ (Näherung): Eingaben
     Brennweite (1–2000 mm), Sensorformat (Vollformat, APS-C, MFT, 1 Zoll, Smartphone mit
     gerundetem Crop-Faktor und Sensorfläche), Auflösung (MP) und Blende (f/0,7–32). Ausgabe:
     NPF-Regel `(35 × Blende + 30 × Pixelgröße in µm) / Brennweite` mit aus Sensorfläche und
     Auflösung geschätzter Pixelgröße, 500-Regel `500 / (Brennweite × Crop)` und der kleinere
     Wert als vorsichtigerer Startwert. Dazu Einordnung der Lichtlage (Sonne über −6°: zu hell;
     −6° bis −18°: Dämmerung; unter −18°: astronomisch dunkel) mit Mondhöhe/-beleuchtung
     desselben Standorts, ISO-Startwerten bei offener Blende (400–800 bei hellem Mond, 800–1600
     in der Dämmerung, 1600–3200 bei dunklem Himmel) und Blendenhinweis. Reine Rechnung im
     Browser, keine Speicherung, keine Kamerasteuerung, keine Garantie für die Belichtung.
   - **Beobachtungsalarm** im Untertab „Einstellungen“: scharfschalten, dann einmal pro
     „Jetzt beobachten“-Phase ein Ton (Web Audio, 880/1175 Hz) und Vibration. „Alarm testen“
     spielt beides sofort. Optional zeigt ein Systemhinweis den Alarm an; der Schalter fragt
     die Browser-Freigabe erst per Knopfdruck ab. Beobachtungsalarm, Bz-Vorwarnung,
     Systemhinweis und Wahrscheinlichkeitsschwelle werden lokal im Browser gespeichert
     (`localStorage`, Schlüssel `substorm-alert-v1`); der ausgelöste Zustand und der Zeitpunkt
     der letzten Auslösung werden nicht gespeichert. Der Systemhinweis wird nach dem Neuladen
     nur wieder eingeschaltet, wenn der Browser ihn weiterhin erlaubt. Nach dem Neuladen gibt
     der Browser Ton erst nach der ersten Berührung frei; ein weiterhin aktiver Alarm kann
     dann erneut auslösen. Für Hinweise registriert die App bei Bedarf den Service Worker
     `public/sw.js` (Scope der App) und nutzt `registration.showNotification`; das funktioniert
     auch auf Android-Chrome, wo der `Notification`-Konstruktor der Seite nicht erlaubt ist.
     Der Service Worker cached keine Seiten und speichert nichts. Erst ein anderes Verdikt
     setzt die Phase zurück. Bei verstecktem Tab wird nicht ausgelöst und nach dem
     Sichtbarwerden nachgeholt. Es gibt keinen Push und keinen Warndienst. Die Outdoor-Leiste
     zeigt den Alarmstatus auf jedem Tab, solange sie eingeblendet ist; die Übersicht zeigt
     ausgelöste Hinweise.
   - **Bz-Vorwarnung** (optional, unabhängig vom Beobachtungsalarm): Der Schalter im
     Alarmbereich unter „Einstellungen“ meldet einmal je Episode mit Ton, Vibration und optionalem Systemhinweis,
     wenn der letzte Bz-Wert (GSM) auf −8 nT oder tiefer fällt oder der Sonnenwind 550 km/s oder
     mehr erreicht – auch bevor die 60-Minuten-Wahrscheinlichkeit die gewählte Schwelle
     überschreitet. Die Episode bleibt aktiv, solange Bz ≤ −5 nT oder der Sonnenwind ≥ 500 km/s
     ist; erst danach kann eine neue Vorwarnung auslösen. Fehlende oder ältere Daten (> 15 min)
     lösen nicht aus; bei verstecktem Tab wird die Meldung nachgeholt, wenn die
     Eintrittsbedingung beim Sichtbarwerden noch gilt. Höhere Fehlalarmgefahr, nur bei
     geöffnetem Tab; der Schalter wird lokal gespeichert, der ausgelöste Zustand nicht.
     Kein Push, kein Warndienst.
   - Klarer **Substurm-Ausblick** mit Wahrscheinlichkeit für das 60-Minuten-Fenster nach Ankunft
     des aktuellen Sonnenwinds an der Erde, Ankunftszeit und Prognosefenster in UTC. Er ist das
     **Hauptmodell** für draußen (60-Minuten-Modell 3.0.0).
   - **Substurm-Onset-Prognose** (eigenes, eingefrorenes v5-Modell, LightGBM + XGBoost,
     99 Features; steht als **zweites Modell** in einem eingeklappten `<details>` unter „Daten
     & Modelle“ und wird erst beim Öffnen geladen; die Gewichte umfassen ca. 16,8 MB und
     werden einmal abgerufen, auch für den Verlauf im Web Worker):
     kalibrierte Wahrscheinlichkeiten für die nächsten 15, 30 und 60 Minuten aus
     1-Minuten-Rohdaten der aktiven SWPC-Quelle (SOLAR-1 primär, ACE nur als Backup; DSCOVR/IMAP
     nie, Quellen nie gemischt). Die L1-Werte werden kausal auf Erdzeit verschoben
     (`floor_minute(obs + 1.410.000 km / speed)`, 150–2200 km/s, Lag ≤ 180 min).
     Qualitäts-Chips zeigen Rohabdeckung, gültige IMF-/Plasma-Minuten und gefüllte kurze
     Lücken; unter 50 % erscheint keine Zahl. Zusätzlich erscheint keine Wahrscheinlichkeit, wenn
     die jüngste aktive SWPC-Beobachtung älter als 15 Minuten ist („Keine Aussage – SWPC-Daten
     veraltet“). Die Kachel ist für draußen gestaltet: große, klare Zahlen und einfache Sprache.
     Sie zeigt eine Lage („Ruhig“ / „Beobachten“ / „Erhöht“), drei Horizontkarten mit großem
     Bereich (min–max %), LightGBM-/XGBoost-Werten, Einstufung gegen die vorläufige
     5-%-Alarmgrenze, Basisrate, 60-Minuten-Tendenz, 24-h-Hoch und Modellspanne. Schwellen, rohe
     Margins sowie Holdout- und Kalibrierkennzahlen 2024–2026 (TSS, PR-AUC, Brier, ECE) stehen
     in einem eingeklappten Detailbereich. Ausführliche Kennzahlen und Betriebspunkte im Tab
     „Prüfung“. Kein operativer Schwellenwert; die Holdout-Kennzahlen sind eingefroren
     übernommen und wurden für diese App nicht neu berechnet.
     Unter der Kachel zeigt die **Verlaufskachel** standardmäßig das Archiv der tatsächlich
     ausgegebenen Prognosen (24 h / 7 / 30 Tage), sonst den rückblickenden 24-h-Verlauf
     (6/12/24 h aus aktuellen SWPC-Rohdaten, gleiche Mindestgrenzen, Lücken bleiben leer, keine
     Interpolation). Sie bietet Horizont- und Modellfilter, Schwellenlinien, Quellenband,
     AL-Onset-Marker, Antippen/Tastatur für Werte, Wertetabelle und zugeklappte Details zu
     Abdeckung, Revisionen, Kalibrierbereich, Eingaben und AL-Prüfung. Das Archiv bleibt bei
     veralteten Live-Daten mit Warnhinweis sichtbar, der Rückblick dann nicht. Die Live-Ansicht
     aktualisiert automatisch alle 5 Minuten (Pause bei verstecktem Tab), mit Countdown und
     Knopf „Jetzt aktualisieren“; die Verlaufsberechnung läuft in einem Web Worker, der die
     bereits geladenen Modelle übernimmt (mit Main-Thread-Fallback).
   - Wählbare **Schwelle** (0,2–0,6) im Untertab „Einstellungen“ mit den gemessenen Folgen im
     Test 2022–2024: erkannte Onsets und Fehlalarm-Episoden pro Tag (Daten aus
     `public/data/validation-model.json`). Dieselbe Wahl gilt im Tab „Prüfung“; sie wird lokal
     im Browser gespeichert (`substorm-alert-v1`).
   - **Lokale Sichtbarkeit** (Näherung, Untertab „Vor Ort“): korrigierte geomagnetische
     Breite (CGM) und magnetische Ortszeit des Standorts im Vergleich zum Oval (statische
     Tabelle, Bezugsjahr 2025, 110 km; unter 20° N und auf der Südhalbkugel Dipol-Fallback),
     Sonnenhöhe (Dunkelheit),
     aktuelle Bewölkung, gefühlte Temperatur, Wind und Regen von Open-Meteo, Himmelsrichtung
     zum Oval mit Kompasshilfe sowie Ortsverwaltung. Standort per Ortssuche, Eingabe oder
     Browser-Freigabe (Standard 60,17° N, 24,94° O); dieselben Angaben nutzt der Schnellstatus.
     Die Ortssuche nutzt einen GeoNames-Auszug (CC BY 4.0, Stand 25.12.2026) als lokale JSON:
     73.832 Orte, einmal beim ersten Suchen geladen, danach im Browser durchsucht (keine
     Geokodierungsabfrage pro Eingabe).
   - WINDMI-Modell-AL (Aktuell, Minimum, erkannte Onsets) und Laufzeit L1 → Erde.
   - Polarlicht-Oval (Breite MLAT und MLT) im Untertab „Übersicht“, aus dem Modell-AL mit dem
     Feldstein-Starkov-Modell (Starkov 1994a; Sigernes et al. 2011), für die erwartete Erdezeit
     (L1-Laufzeit berücksichtigt). Die Anzeige nennt zusätzlich zur magnetischen Ortszeit die
     aktuelle UTC-Zeit, die erwartete Erdezeit sowie MLT und CGM-Breite des gewählten
     Standorts (Bezugsjahr 2025, 110 km; unter 20° N und auf der Südhalbkugel
     Dipol-Näherung). MLT-Strahl, Standortpunkt und die Lage zum Oval sind im Diagramm
     markiert bzw. darunter genannt. Die Oval-Schwelle für den gewählten Ort wird dort als
     Näherung genannt (diffuses Licht und Hauptoval ab welchem |Modell-AL| bei jetziger MLT,
     Rückwärtssuche im Ovalmodell, 18–650 nT).
   - Diagramm Bz und Modell-AL der letzten ~7 h. Für den WINDMI-Vorlauf werden bis zu
     48 h Solarwinddaten verwendet; bei weniger als 48 h Vorgeschichte erscheint eine Warnung.
2. **Beispiele (Demo)** (neuer Tab): zwei echte Stürme aus dem Sturmarchiv
   (`public/data/storms/2024-10-06.json` als G3 und `public/data/storms/2024-10-10.json` als G4),
   Schritt für Schritt gelesen: Sonnenwind (Bz, Geschwindigkeit), 60-Minuten-Onset-Wahrscheinlichkeit
   mit Schwelle 50 % (Modell 3.0.0), WINDMI-Modell-AL gegen beobachtetes AL und die Onset-Bilanz
   (Trefferquote, Basisrate, Alarmdauer). Fokus jeweils auf einen bestätigten Onset; Diagramme
   und Kennzahlen werden zur Laufzeit aus den Archivdateien abgeleitet (keine neuen Modelle,
   keine Interpolation). Dazu eine Karte „So nutzt du die Demo für die Live-Ansicht“ und ein
   Klappbereich „Kennzahlen einfach erklärt“. Die 60-Minuten-Wahrscheinlichkeit der Demo ist
   nicht mit der v5-Onset-Kachel (15/30/60 min) zu verwechseln.
3. **Live-Magnetometer** (clientseitig, drei Netze plus Boden-Erkennung):
   - **Substurmerkennung vom Boden** mit einem Ring aus sieben INTERMAGNET-Stationen auf einem
     Breitengrad-Gürtel bei 63–69° geomagnetischer Breite (College, Yellowknife, Fort Churchill,
     Narsarsuaq, Abisko, Lycksele, Sodankylä; BGS GIN/HAPI, 1-Minuten-X). Index IL = untere
     Einhüllende von ΔX (Referenz: Median von [t − 120, t − 60] min); Onsets nach Newell &
     Gjerloev (2011), wie für AL. Anzeige von IL-Kurve (3 h), Onsets, Status und Stationen.
     Test 2016 gegen AL-Onsets: 47,4 % innerhalb ±15 min erkannt, Korrelation IL–AL 0,74
     (Details unten und in [VALIDATION.md](VALIDATION.md)). Unabhängig vom Wahrscheinlichkeitsmodell.
   - **Anzeige** der 1-Minuten-X-Werte aus Finnland (FMI Open Data WFS, CC BY 4.0), Alaska
     (USGS Geomagnetism Web Service, Public Domain; Barrow, Deadhorse, College, Sitka, Shumagin)
     und Nordeuropa/Svalbard (INTERMAGNET über BGS GIN/HAPI; Sodankylä, Kiruna, Abisko, Lycksele,
     Hornsund; frei mit Quellenangabe): 2-Stunden-Kurven mit Stationsauswahl, ΔX gegen den Median
     der ersten 10 Minuten, automatische Aktualisierung alle 2 Minuten. Reine Anzeige; nicht Teil
     des Modells. Quellenprüfung in [VALIDATION.md](VALIDATION.md).
4. **GEM-Reproduktion 3.–7. Oktober 2000** (clientseitig): WINDMI mit nominellen Parametern
   (Mays et al. 2009) und gleichgerichteter v·Bs-Kopplung gegen beobachtetes AL (OMNI 5-min).
   Angepasst wurde nichts. Gemessen: ARV 0,484, Korrelation 0,764, RMSE 223,7 nT (gesamt);
   veröffentlichte Referenz für diesen Sturm: ARV 0,78 (Nominellwerte) bzw. 0,58 (optimiert),
   Horton et al. (2005). λ_AL = 3275 A/nT (Spencer et al. 2009).
5. **Prüfung** (neuer Tab): zeigt die wichtigsten Validierungsergebnisse direkt in der App.
   - Wahrscheinlichkeitsmodell Version 3.0.0: Training 2001–2019 (Sonnenzyklen 23 und 24),
     Validierung 2020–2021 nur zur Schwellenwahl, Test 2022–2024 außerhalb des Trainings. Bei
     Schwelle 0,5: ROC-AUC 0,802 (AL) bzw. 0,803 (SML), Brier-Score 0,0998 (AL), 27,1 % der
     AL-Onsets und 28,2 % der SML-Onsets erkannt, 0,15 (AL) bzw. 0,15 (SML) Fehlalarm-Episoden
     pro Tag, Median-Vorlaufzeit 56 min. Schwellentabelle 0,2–0,6, Vergleich mit Version 2.0.0
     (Training 2001–2013) und Ergebnis je Testjahr. 2019–2024 stammen aus ACE-Echtzeitdaten und
     Kyoto-AL, weil CDAWeb nicht erreichbar war. Details in [VALIDATION.md](VALIDATION.md).
   - Polarlicht-Oval gegen IMAGE-FUV-WIC an allen 734 auswertbaren Tagen (2000–2002), siehe
     Punkt 8.
   - Operative Prüfung im Live-Betrieb: Der Workflow protokolliert die Vorhersage und wertet sie
     täglich gegen AL-Onsets aus; Kennzahlen erscheinen nach genügend Vorhersagen.
6. **Prüfung der Live-Vorhersage 2002–2004 (früheres Modell, Training 2001)**: Rücktest der
   Wahrscheinlichkeitsvorhersage auf OMNI-5-min-Daten gegen AL-Onsets (Newell & Gjerloev-Kriterien)
   und die offizielle SML-Onset-Liste von SuperMAG. Bei Schwelle 0,5 (2002–2004): 34,0 % der
   AL-Onsets und 34,1 % der SML-Onsets mit mindestens einem Alarm in den 60 min davor erkannt;
   Fehlalarmquote 2,66 % (AL) bzw. 2,50 % (SML) der 5-min-Schritte; Median-Vorlaufzeit 56 min.
   Bei Schwelle 0,3: 61,8 % (AL) bzw. 60,5 % (SML) erkannt, aber mehr Fehlalarme.
   Eine auf SML-Onsets trainierte Modellvariante hat dieselbe Rangordnungsgüte (AUC 0,818 gegen AL,
   0,803 gegen SML); bei gleichem Alarmvolumen sind beide Modelle praktisch gleich.
   Diese Zahlen gelten für das frühere Modell; das aktuelle Modell wurde auf 2022–2024 geprüft
   (Punkt 5).
7. **Abgleich des Polarlicht-Ovals mit NOAA OVATION** (siehe [VALIDATION.md](VALIDATION.md)):
   Live-Stichprobe am 18.12.2026 bei ruhiger Aktivität (|AL| 57 nT). Bei Schwelle 10 % liegt die
   äquatorwärtige OVATION-Grenze im Mittel 4,5° weiter äquatorwärts als das Modell, die polwärtige
   Grenze passt besser (mittlere Abweichung −0,9°); OVATION ist 3,6° breiter. Bei 20 % stimmen die Nachtgrenzen
   auf etwa 1° überein, bei 5 % ist OVATION 8,4° breiter. Das Ergebnis hängt stark von der
   Wahrscheinlichkeitsschwelle ab.
8. **Abgleich des Polarlicht-Ovals mit Satellitengrenzen** (siehe [VALIDATION.md](VALIDATION.md)):
   alle 734 Tage mit gültigen IMAGE-FUV-WIC-Grenzen (Version 2) aus 2000–2002, 171 311 Zeitpunkte
   und 1 539 677 MLT-Sektoren. Satellit und Modell werden in CGM verglichen; die WIC-Grenzen
   werden von AACGM nach CGM umgerechnet (geprüfte Tabellen-Näherung, Fehler in der Breite
   höchstens 0,08°). Die polwärtige Grenze passt gut (Abweichung +1,4°, MAE 2,9°). Die
   äquatorwärtige WIC-Grenze liegt im Mittel 5,1° weiter äquatorwärts (MAE 5,3°; aktiv 6,0°,
   ruhig 4,4°) und das WIC-Oval ist 6,6° breiter. Gegen die Modellgrenze des diffusen Polarlichts
   (Feldstein-Starkov, m = 2) sinkt die äquatorwärtige Abweichung auf −1,9° (MAE 2,9°). Die
   frühere Stichprobe von 7 Tagen (3 167 Zeitpunkte, 29 904 Sektoren) zeigt dieselbe Richtung:
   äquatorwärts −5,3°, polwärts +0,7°, Breite +6,0°, diffus −1,7°.
9. **Methodik, Grenzen, Quellen, Datenschutz** mit Links zu den Studien und Datensätzen sowie
   Datenschutz-Hinweisen nach DSGVO (Verantwortlicher, lokale Speicherung, Standort/Kompass,
   externe Datenabrufe mit Anbietern und Drittländern, Rechtsgrundlagen, Speicherdauer, Rechte).
10. **Gegenprobe: geomagnetische Stürme G1 bis G5** (eigene Seiten `/sturm` und
   `/sturm/<slug>`, verlinkt im Kopf der App und im Tab „Prüfung“): 179 Stürme seit 2023 mit
   Kp ≥ 5− (Stufen G1 bis G5; 106 G1, 43 G2, 18 G3, 11 G4, 1 G5), Auswertung nach Stufe. 4
   weitere G1-Stürme hatten zu wenige ACE-Daten und sind nicht enthalten. Für jeden Sturm:
   beobachtetes AL (WDC Kyoto) gegen WINDMI-Modell-AL, Wahrscheinlichkeit des Modells 3.0.0 mit
   Schwelle 0,5, Onsets, ARV, Korrelation, AUC, Brier, Alarmstunden und Fehlalarme/Tag. Daten:
   ACE-1-min-Echtzeitdaten (NOAA-SWPC-Archiv über NASA Solarsoft), auf Erde verschoben und zu
   5-min-Mitteln gemittelt; GFZ Kp; Kyoto Dst. Die Modelle wurden nicht verändert. Ergebnis:
   WINDMI arbeitet bei G2 und G3 am besten (Median-ARV 0,83 und 0,82; Median-r 0,68 und 0,66),
   bei G1 schwächer (Median-ARV 0,98, nur 52 % mit ARV ≤ 1) und bei G4/G5 unzuverlässig
   (Median-ARV 0,83 mit Ausreißern bis 2,67 bei G4, G5 5,28; Mai 2024 −6089 statt −3338 nT).
   Wahrscheinlichkeitsmodell (3.0.0): Median-AUC 0,72–0,77 bei G1 bis G4, je Sturm 0,45–0,96;
   Trefferquote Median 30 % (G1) bis 59 % (G4), Basisrate 31–38 %, Alarmzeit Median 3–15 h
   (G1–G4) und 53 h (G5). Die Stürme 2023–2024 fallen in den Testzeitraum 2022–2024, die von
   2025–2026 liegen danach; alle liegen außerhalb des Trainingszeitraums 2001–2019. Drei
   frühere Adressen der alten G4/G5-Seiten (`/sturm/2023-03-24`,
   `/sturm/2024-08-12`, `/sturm/2025-04-16`) bleiben gültig und leiten mit Meta-Refresh,
   JavaScript und Link auf die neuen Seiten weiter (statische Seiten ohne Server); die
   Zuordnung steht in `public/data/storms/index.json` unter `aliases` und auf `/sturm` unter
   „Frühere Adressen“. Details in [VALIDATION.md](VALIDATION.md).

## Installation als PWA

Die Seite lässt sich in Chrome oder Edge als App installieren („App installieren“ im
Browsermenü; auf Android erscheint sie dann wie eine eigene App auf dem Startbildschirm).
Dafür sorgen `src/app/manifest.ts` (Name, Kurzname „Polarlicht“, `display: standalone`,
Start-URL und Scope passend zum Basis-Pfad `/substorm-aurora-forecast/`, Theme- und
Hintergrundfarbe `#0b1020`) sowie Icons unter `public/icons/` (192 px, 512 px, maskierbar
512 px, Apple-Touch-Icon 180 px, Favicon 32 px). Im Seitenkopf stehen Manifest-Link,
Icon-Links und `<meta name="theme-color" content="#0b1020">`.

Die PWA trägt eine SemVer-Version. Sie steht in `package.json` und `package-lock.json`;
`next.config.ts` setzt sie zusammen mit der kurzen Commit-Kennung als Build-ID beim Build ein
(`NEXT_PUBLIC_APP_VERSION`, `NEXT_PUBLIC_BUILD_ID`; in GitHub Actions aus `GITHUB_SHA`, lokal
`lokal`). Die Fußzeile der App und der Gegenprobe-Seite zeigt „Version X.Y.Z · Build <Kürzel>“.
Die Version wird bei jedem Push auf `main` automatisch nach dem Aufwand erhöht:
`scripts/bump-version.mts` zählt die geänderten Zeilen (hinzugefügt und gelöscht) im
Push-Bereich in Code, Styles, Tests, Workflows, Doku und `package.json`; generierte Daten unter
`public/data` und `public/models`, Modelldateien, Sperrdateien, Typdeklarationen und Binärdateien
zählen nicht. Bis 99 Zeilen gibt es einen Patch-Bump (`X.Y.(Z+1)`), ab 100 einen Minor-Bump
(`X.(Y+1).0`), ab 1000 einen Major-Bump (`(X+1).0.0`); `BREAKING CHANGE` oder `!:` in einer
Commit-Nachricht des Pushs erzwingt Major. Ein Push ohne gezählte Zeilen erhöht nicht. Der
Deploy-Workflow schreibt die neue Version als `github-actions[bot]`-Commit zurück auf `main`
und baut danach mit ihr; `workflow_dispatch` und Pushes mit dem Workflow-Token lösen keine
weitere Erhöhung aus. Setzt ein Push die Version in `package.json` bereits selbst, gilt diese und
die Automatik erhöht für diesen Push nicht. `--dry-run` an `scripts/bump-version.mts` zeigt das
Ergebnis nur an. Die Build-ID bleibt der auslösende Commit.
Das Manifest behält bewusst ein stabiles `id`
(`/substorm-aurora-forecast/`) und kein Versionsfeld: Das Web-App-Manifest kennt kein
Standard-Versionsfeld, und ein wechselndes `id` würde bei jedem Release eine neue Installation
anlegen.

Die installierte App erkennt eine neue Version ohne zusätzlichen Dienst über die beim Build
erzeugte statische Datei `version.json` (Version, Build-ID, Bauzeitpunkt). Nur im
Standalone-Modus fragt die App diese Datei derselben Seite beim Start, beim Zurückkehren in den
Vordergrund, nach „online“ und danach alle 15 Minuten ab (`cache: "no-store"` mit
Zeitstempel-Parameter). Ist der Remote-Build neuer, erscheint oben ein Hinweis mit „Neu laden“;
der Knopf lädt die Seite mit einer Cache-Umgehung neu. Ein älterer oder identischer Build, ein
normaler Browser-Tab und Fehler zeigen keinen Hinweis. Es gibt weiterhin keinen
Cache-Service-Worker und keine Abfrage bei einem fremden Dienst.

Die Installation ist kein Offline-Modus: Es gibt weiterhin keinen Cache-Service-Worker, die
Seite braucht Internet. Der bestehende `public/sw.js` wird nur bei Bedarf für den optionalen
Systemhinweis registriert. Es gibt keinen Play-Store-Eintrag und keine TWA-Verknüpfungsdatei
(`assetlinks.json`). Die Icons erzeugt `node scripts/generate-pwa-icons.mjs` (Aufruf
`npm run icons:build`) ohne Bildbibliothek.

## Outdoor-Bedienung

Die App übernimmt von Material Design nur die Aktionssymbole (Material Icons, Google,
Apache 2.0) und Grundregeln für die Bedienung: Schaltflächen, Reiter, Klappzeilen und
Formularfelder sind mindestens 48 px hoch, Fokus ist sichtbar, und Icons werden als Inline-SVG
ohne Icon-Schrift oder externen Abruf geladen. Inline-Textlinks und -Textknöpfe in Fließtexten
bleiben kompakt. Farbwelt, Diagramme, Tabellen, Nachtmodus und Outdoor-Leiste bleiben
eigenständig; es gibt kein vollständiges Material-Theme.

Eine Leiste am unteren Rand ist auf jedem Tab der Hauptseite verfügbar und für Handschuhe
ausgelegt (Schaltflächen mindestens 48 px hoch):

- **Nachtmodus:** Rot-/Bernsteinpalette auf Schwarz (Text `#ff7a52` auf `#0a0503`/`#000`), um
  die Nachtsicht zu schonen. Gilt für alle Tabs und Diagramme.
- **Dimmer:** 0–80 % in 10-%-Schritten über −/+ (48 px) oder Schieberegler. Eine schwarze
  Schicht über der Seite dunkelt nur die Anzeige ab, nicht die Systemhelligkeit; die Bedienung
  bleibt möglich. Die Einstellung wird zusammen mit dem Nachtmodus und dem Ein-/Ausblendzustand
  nur lokal im Browser gespeichert (`localStorage`, Schlüssel `substorm-outdoor-v1`) und vor
  dem ersten Bild angewendet, damit nachts kein heller Bildschirm aufblitzt und eine
  ausgeblendete Leiste nicht kurz erscheint.
- **Bildschirm wach halten:** nutzt die Browser-Funktion Screen Wake Lock
  (`navigator.wakeLock.request("screen")`). Der Schalter zeigt „Bildschirm bleibt an“, wenn die
  Sperre aktiv ist. Der Browser gibt sie beim Ausblenden des Tabs frei; beim Zurückkehren
  fordert die Seite sie erneut an. Lehnt der Browser ab, erscheint „Erneut versuchen“;
  unterstützt er die Funktion nicht, bleibt der Knopf deaktiviert („Nicht verfügbar“). Das
  Wachhalten gilt nur für diese Seite und belastet den Akku.
- **Alarmstatus:** zwei Anzeigen darüber, ob Beobachtungsalarm und Bz-Vorwarnung aktiv sind,
  und bei eingeschaltetem Systemhinweis der Zusatz „Systemhinweis an“. Die Anzeigen sind rein
  lesend; geschaltet wird unter „Einstellungen“.
- **Ein-/Ausblenden:** Der Pfeil-Knopf rechts oben blendet die Leiste aus; unten rechts bleibt
  „Outdoor-Leiste einblenden“ sichtbar. Der Fokus wechselt mit, der Zustand wird lokal
  gespeichert; Nachtmodus, Dimmer und ein laufendes Wachhalten bleiben erhalten.
- Keine Netzabfragen und keine Speicherung außerhalb des Geräts.

## Rechenkern

- `src/lib/windmi.ts`: 8 gekoppelte nichtlineare ODEs (Horton & Doxas 1996; Horton et al. 2018,
  Gl. 1–8), Runge-Kutta 4. Ordnung mit 5-s-Schritt, nominelle Parameter nach Mays et al. (2009)
  Tabelle 1. Ausgaben: AL = −I₁/λ_AL, Dst über die Dessler-Parker-Sckopke-Beziehung.
  Kopplungen: gleichgerichtetes v·Bs (WINDMI-Eingang) und Newell-Reconnectionsrate
  dΦ_MP/dt = v^(4/3)·B_T^(2/3)·sin^(8/3)(θ/2) (Newell et al. 2007/2008).
- `src/lib/probabilistic.ts`: Merkmale und Vorhersage mit `src/lib/probabilistic-model.json`
  (Version 3.0.0). Training: 2001–2019 (5-min-Daten, 1 997 503 Beispiele, Onsets aus 1-min-AL
  nach Newell & Gjerloev 2011); Validierung 2020–2021 nur zur Schwellenwahl; Test: 2022–2024
  (315 420 Beispiele, Basisrate 13,7 %). Testwerte bei Schwelle 0,5: ROC-AUC 0,802, Brier 0,100,
  TSS 0,154. 2001–2018 aus OMNI, 2019–2024 aus ACE und Kyoto (siehe unten). Erstellt von
  `scripts/train-probabilistic-long.mjs`.
- `src/lib/auroral-oval.ts`: Feldstein-Starkov-Oval (Starkov 1994a; Koeffizienten aus Sigernes
  et al. 2011, Anhang A). Eingabe ist |AL| (auf 18–650 nT begrenzt), Ausgabe sind polwärtige und
  äquatorwärtige Grenze sowie die Grenze des diffusen Polarlichts über MLT. Anzeige in
  `src/components/AuroralOvalChart.tsx`.
- `src/lib/gem.ts`: liest `public/data/gem-2000-10.json` (statisch eingebunden) und berechnet
  die Reproduktion im Browser.
- `src/lib/live.ts`: holt und verschmilzt die SWPC-Dateien im Browser, bildet 5-Minuten-Mittel,
  führt WINDMI und das Wahrscheinlichkeitsmodell aus. Cache 45 s. Aus denselben Rohdaten wählt
  `buildOnsetLiveData` die 1-Minuten-Zeilen der aktiven Quelle für die Onset-Kachel; die
  5-Minuten-Pipeline bleibt davon unverändert.
- `src/lib/substorm-onset-features.ts`: kausale 64-Feature-Pipeline des eingefrorenen
  v5-Onset-Modells (L1-Shift auf Erdzeit, 99 Features, 120-Minuten-Basis/360-Minuten-Kontext, Kopplungen, Geometrie).
  Port der Python-Referenz; geschlossene Lücken ≤ 5 min werden vorwärts gefüllt und maskiert,
  offene Randlücken nie; fehlende Werte bleiben NaN. `*_last` ist der ungefüllte Rohwert der
  Minute t − 1.
- `src/lib/substorm-onset-models.ts`: Parser und Auswertung der sechs eingefrorenen Booster
  (LightGBM-Text und XGBoost-JSON, je nach Horizont 256 bis 300 Bäume) und der stückweisen linearen Kalibrierung
  (`isotonic_linear`). Lädt Manifest und Modelle aus `public/models/substorm-onset/`.
- `src/lib/substorm-onset.ts`: Quellenpolitik für die 1-Minuten-Rohdaten (SOLAR-1 primär, ACE
  nur als Backup, nie mischen, DSCOVR/IMAP nie), Rohzeilen zusammenführen, Kachelstatus
  (Laden, Modellfehler, Datenfehler, veraltete Daten, unvollständige Eingaben, ok) und
  Modell-Cache pro Seitenaufruf. Mindestqualität: ≥ 50 % Rohabdeckung im 120-Minuten-Fenster
  und ≥ 50 % gültige IMF- und Plasma-Minuten. Datenalter: Liegt die jüngste aktive
  SWPC-Beobachtung mehr als 15 Minuten vor der Prüfzeit (`nowMs`, Standard `Date.now()`),
  lautet der Status `stale` und es werden keine Wahrscheinlichkeiten ausgegeben (gleiche
  Grenze wie `max_data_age_minutes = 15` im Python-Live-Pfad).
- `src/lib/substorm-onset-holdout.ts`: liest die v5-Kalibrierfenster-Kennzahlen aus
  `public/data/onset-holdout.json` (aggregierte Werte, ohne Rohdaten; Dateiname historisch)
  und liefert Einträge sowie Min/Max-Werte für die Kurzzeile der Kachel.
- `src/components/OnsetLiveSection.tsx`: koordiniert Onset-Kachel und Verlaufskachel im
  eingeklappten Detailbereich „Zweites Modell“ unter „Daten & Modelle“ (wird erst beim Öffnen
  gemountet): Modellladen (Cache, Wiederholen), Status, Verlaufsberechnung im Web Worker
  (`src/workers/onset-history.worker.ts`, erhält die geparsten Modelle aus dem Main Thread und
  lädt die Gewichte nicht erneut; Fallback im Main Thread) und Archiv- sowie
  Prüfdatei-Abruf. Die Aktualisierungsleiste der Live-Ansicht liegt separat in
  `src/components/LiveRefreshBar.tsx` (Stand, Datenalter, Countdown, „Jetzt aktualisieren“).
- `src/components/OnsetCard.tsx`: Kachel „Substurm-Onset-Prognose“ in Outdoor-Ansicht (Lage,
  drei Horizontkarten mit Bereich, Modellwerten, Einstufung gegen das vorläufige 5-%-Alarmbudget
  und Basisrate, Kurzfassung mit 60-Minuten-Tendenz, 24-h-Hoch und Modellspanne; Details mit
  Tabelle, Ausgabezeit/Erdzeit/Randlücke, Qualitäts-Chips, Schwellen, Roh-Margins und
  Kalibrierfenster-Tabelle). Zeigt bei veralteten Daten keine Wahrscheinlichkeit. Kennzahlen zusätzlich
  im Tab „Prüfung“ (`src/components/ValidationTab.tsx`). Modell-README mit Feature-Vertrag und
  Prüfsummen: `public/models/substorm-onset/README.md`.
- `src/lib/substorm-onset-history.ts`: baut den rückblickenden 24-h-Verlauf der
  Onset-Wahrscheinlichkeiten (15-Minuten-Raster, 97 Punkte) aus den aktiven SWPC-Rohdaten:
  kausaler L1-Shift, 99 Features je Ausgabezeit, gleiche Mindestgrenzen (≥ 50 %
  Rohabdeckung/IMF/Plasma, Randlücke ≤ 15 min) und dieselben eingefrorenen Modelle; fehlende
  Fenster bleiben `null` (nie 0, keine Interpolation), Diagnosen je Punkt erklären Lücken.
- `src/lib/substorm-onset-archive.ts`: kompaktes Archivformat (`onset-archive/1`, ca. 32 Tage,
  15-Minuten-Takt, Deduplizierung, Größendeckel), Parser und Abruf. Enthält nur abgeleitete
  SWPC-Modellwerte, keine SuperMAG- und keine SWPC-Rohdaten.
- `src/lib/substorm-onset-series.ts`: einheitliche Diagrammserie für Archiv und Rückblick
  (6/12/24 h bzw. 24 h/7/30 Tage), Lückenursachen, Quellenwechsel, Höchstwert und
  Tagesübersicht; `src/lib/substorm-onset-summary.ts`: Lage, Bereich, Basisrate, vorläufige
  Schwelle, 60-Minuten-Trend, 24-h-Hoch, Modellspanne und Einigkeit.
- `src/lib/substorm-onset-verification.ts`: AL-Onsets nach Newell & Gjerloev (2011) aus OMNI
  1-min, Abdeckungsprüfung, rollierende Auswertung (7 Tage / 30 Tage / gesamt), Parser und Abruf
  der Prüfdatei. `src/lib/substorm-onset-monitoring.ts`: Archivabdeckung, Revisionen
  (Archiv gegen Rückblick), Kalibrierstützstellen-Bereich, Eingabe-Plausibilität,
  Aktivitäts-Terzile.
- `src/components/OnsetHistoryCard.tsx`, `src/components/OnsetHistoryChart.tsx`,
  `src/components/OnsetMonitoringPanel.tsx` und `src/components/OnsetVerificationPanel.tsx`:
  Verlaufskachel (Archiv/Rückblick, Filter, Schwellen, Quellenband, AL-Marker, Touch-Tooltip,
  Wertetabelle) und zugeklappte Details zu Verlässlichkeit, Drift und AL-Prüfung. Teilt den
  Modell-Cache mit der Kachel; Archiv bleibt bei veralteten Daten sichtbar, Rückblick nicht.
- `scripts/onset-forecast-log.mts`: hängt die aktuelle Onset-Ausgabe an das Archiv an.
  `scripts/evaluate-onset-log.mts`: lädt OMNI 1-min-AL (CDAWeb HAPI, Cache), bestimmt Onsets und
  schreibt `public/data/onset-verification.json` (Status `no_archive`,
  `no_omni_coverage`, `too_few_samples`, `omni_unavailable`, `ok`).
- `.github/workflows/onset-check.yml`: Protokoll alle 15 Minuten auf den Branch `onset-log`,
  tägliche Auswertung, Commit der Prüfdatei auf `main` und expliziter Deploy-Anstoß.
- `tests/substorm-onset.test.ts` und `tests/fixtures/substormOnsetGolden.json`: Paritätstest
  gegen die Python-Referenz (L1-Shift, 99 Features, Qualität, rohe Margins und kalibrierte
  Wahrscheinlichkeiten, `vx`-Rückfall), SHA-256-Prüfung der Booster, Quellenpolitik, Zustände
  einschließlich veralteter Daten (> 15 min), Konsistenz der Holdout-Kennzahlen
  (`public/data/onset-holdout.json`, Kalibrierfenster 2025-11 bis 2026-10) mit den Manifest-Schwellen und den Reliabilitäts-Bins
  sowie der 24-h-Verlauf (Kausalität, aktueller Punkt = Kachelwert, Lücken als `null`).
  `tests/substorm-onset-archive.test.ts` prüft Archivformat, Deduplizierung, Pruning, Serien,
  Lücken, Quellenwechsel, Kurzfassung, Trend, Monitoring und die AL-Auswertung (Onset-Regeln,
  Abdeckung, Labels, Status, Parser, Prüfdatei). `tests/storm-demo.test.ts` prüft die
  Demo-Auswahl (G3/G4) und die abgeleiteten Werte gegen die Archivdateien.
  `tests/outdoor-status.test.ts` prüft den Schnellstatus samt Grenzfällen (fehlende Werte,
  Datenalter, Schwellen, Tag/Wolken), Dimmer- und Nachtmodus-Einstellungen mit Boot-Skript
  sowie die lokale Himmelsgeometrie; `tests/alert-settings.test.ts` prüft die lokalen
  Warn-Einstellungen (Standardwerte, tolerantes Parsen, erlaubte Schwellen, Normalisierung);
  `tests/live-windmi.test.ts` prüft die 60-Minuten-Tendenz.
  `tests/outdoor-photo.test.ts` prüft Mondphase und -höhe, Dämmerung, Himmelsrichtung und
  Kompasspunkt, gespeicherte Orte (Prüfung, Limit 5, Auswahl, Löschen, Parsen), die
  Nachtfenster (Kriterien, Grenzwerte, Lücken, laufendes Fenster, Polartag/-nacht), den
  Beobachtungsalarm (einmal pro Phase, versteckter Tab, Reset), die Bz-Vorwarnung (Schwellen,
  Hysterese, versteckter Tab, veraltete Daten, Formatierung) und den Belichtungsrechner
  (NPF-/500-Regel, Crop, Pixelgröße, Lichtlage, Formatierung). `tests/cgm-oval.test.ts` prüft
  die CGM-Näherung (Breite, MLT, Dipol-Fallback), die Oval-Lage, die Oval-Schwelle (Rückwärtssuche,
  Monotonie-Grenzfälle, Südhalbkugel, Modellgrenze, Formatierung) und die Formatierung der
  nächsten klaren, dunklen Lücke.   `tests/app-version.test.ts` prüft Versions- und Build-Label,
  die SemVer-Version in `package.json`/`package-lock.json` und die stabile Manifest-ID;
  `tests/version-bump.test.ts` prüft die automatische Versionserhöhung (gezählte Dateien,
  Aufwandsgrenzen, Breaking-Marker, manuellen Vorrang und SemVer-Sprünge);
  `tests/pwa-update.test.ts` prüft den Parser für `version.json`, den Versionsvergleich
  (inklusive veralteter Datei und gleicher Bauzeit) und den Basis-Pfad.
  `tests/pwa-manifest.test.ts` prüft Manifest, Installierbarkeit und Icons.
  `tests/place-search.test.ts` prüft die Textfaltung, die Indexprüfung und das Ranking der
  Ortssuche (exakter Name, Präfix, Wortanfang, Teilstring, Alternativnamen) sowie Smoke-Tests
  gegen die echte `public/data/places.json` (Wien/Vienna, München/Munich, Kopenhagen,
  Tromsø, Rovaniemi, Reykjavík, Abisko, Kilpisjärvi, Helsinki/Helsingfors). Aufruf:
  `node --experimental-strip-types --test tests/*.test.ts`.
- `src/lib/magnetometer.ts`: holt FMI-WFS-, USGS- und INTERMAGNET-Daten (BGS GIN/HAPI) im
  Browser, bildet ΔX und die 10-Minuten-Änderung. Anzeige in
  `src/components/LiveMagnetometers.tsx` (Aktualisierung alle 2 Minuten). Die Daten sind
  vorläufig und fließen nicht in das Prognosemodell ein.
- `src/lib/ground-substorm.ts`: Boden-Substurmerkennung mit einem Ring aus sieben
  INTERMAGNET-Stationen bei 62,9–68,9° geomagnetischer Breite (BGS GIN/HAPI, xyzf). Bildet den
  Index IL (untere Einhüllende von ΔX) und erkennt Onsets mit den Newell-&-Gjerloev-Regeln.
  Komponente `src/components/GroundSubstorm.tsx` (Live, Aktualisierung alle 2 Minuten); Prüfung
  in `scripts/validate-ground-substorm.mts` → `public/data/validation-ground-substorm.json`,
  angezeigt im Tab „Prüfung“.
- `src/components/LocalVisibility.tsx`, `src/components/useLocalConditions.ts` und
  `src/lib/local-sky.ts`: gemeinsamer Standort- und Wetterzustand für „Lokale Sichtbarkeit“
  und Schnellstatus. Korrigierte geomagnetische Breite (CGM) und MLT aus der statischen
  Tabelle `src/lib/cgm-grid.ts` (NASA OMNIWeb, IGRF-14, Bezugsjahr 2025, 110 km; `src/lib/cgm.ts`
  interpoliert bilinear; unter 20° N und auf der Südhalbkugel Dipol-Fallback mit Pol 80,85° N,
  72,76° W). Die MLT nutzt die vorzeichenrichtige Vektorformel um den CGM-Pol (frühere
  Dipol-MLT hatte ein umgekehrtes Vorzeichen). Dazu Sonnenhöhe, Dämmerung in
  5-Minuten-Schritten, Mondphase/-höhe/-beleuchtung (Schlyter-Näherung), Peilung zum CGM-Pol,
  Vergleich mit den Ovalgrenzen (`src/lib/oval-position.ts`) sowie aktuelle und stündliche
  Open-Meteo-Werte (Bewölkung, Regen, Regenrisiko, gefühlte Temperatur, Wind; CORS, ohne
  Schlüssel). Standort per Ortssuche, Eingabe oder Browser-Freigabe, Standard 60,17° N,
  24,94° O.
- `src/lib/place-search.ts` und `src/components/PlaceSearch.tsx`: lokale Ortssuche über
  `public/data/places.json`. Faltet Groß-/Kleinschreibung und Diakritika (z. B. ø→o, ß→ss,
  æ→ae), rankt exakten Namen, Präfix, Wortanfang und Teilstring; Alternativnamen (Deutsch,
  Englisch, Skandinavisch u. a.) zählen wie der Hauptname, Gleichstände entscheidet die
  Einwohnerzahl. Die Datei wird beim ersten Fokus/Eingeben einmal geladen (Promise-Cache) und
  danach nur im Browser durchsucht; Auswahl füllt Breite, Länge und den Ortsnamen für
  gespeicherte Orte.
- `src/lib/places.ts`: gespeicherte Orte (max. 5), Prüfung auf doppelte Namen/Koordinaten,
  Auswahl, Löschen, lokales Format `substorm-places-v1` mit zuletzt gültigen Koordinaten.
- `src/lib/alert-settings.ts`: lokale Warn-Einstellungen (Beobachtungsalarm, Bz-Vorwarnung,
  Systemhinweis, Wahrscheinlichkeitsschwelle 0,2–0,6), tolerantes Parsen mit Standardwerten,
  Format `substorm-alert-v1`; der ausgelöste Zustand wird nicht gespeichert.
- `src/lib/oval-view.ts`, `src/components/OvalDirection.tsx` und
  `src/components/CompassGuide.tsx`: Näherung für Himmelsrichtung und Höhe zum Oval, Kompasshilfe
  mit Berechtigung, 3-s-Timeout und Differenzanzeige.
- `src/lib/night-windows.ts` und `src/components/NightWindowsCard.tsx`: Fotografie-Fenster aus
  stündlichen Wetterwerten mit den Kriterien Sonne < −18°, Wolken ≤ 50 %, Regen ≤ 0,1 mm,
  Regenrisiko ≤ 50 %; Lücken zählen nie als klar.
- `src/lib/observer-alert.ts`, `src/lib/bz-prewarning.ts`, `src/components/useObserverAlert.ts`,
  `public/sw.js`: Beobachtungsalarm (einmal pro „observe“-Phase, Ton + Vibration, Testknopf,
  optionaler lokaler Systemhinweis nach Browser-Freigabe über `registration.showNotification`,
  nur sichtbarer Tab; Schalter und Schwelle lokal in `substorm-alert-v1` gespeichert,
  ausgelöster Zustand nicht; Ton wird nach dem Neuladen bei der ersten Berührung
  freigeschaltet, Systemhinweis nur bei weiter bestehender Browser-Freigabe wiederhergestellt)
  und unabhängige Bz-Vorwarnung (Schwellen Bz ≤ −8 nT
  oder Sonnenwind ≥ 550 km/s, Hysterese bis Bz > −5 nT und Sonnenwind < 500 km/s, Datenalter
  ≤ 15 min, einmal je Episode, eigener Systemhinweis-Tag). Der Service Worker wird nur bei
  Bedarf für Hinweise registriert, cached nichts und behandelt Klicks auf Hinweise (Tab
  fokussieren oder öffnen).
- `src/lib/oval-threshold.ts`: Rückwärtssuche im Feldstein-Starkov-Oval für den gewählten Ort
  (diffuses Licht und Hauptoval ab welchem |Modell-AL| bei jetziger MLT, 1-nT-Scan über
  18–650 nT mit polwärtiger Grenze, Formatierung für Schnellstatus und Oval-Karte); ohne
  Aussage für die Südhalbkugel.
- `src/lib/aurora-exposure.ts` und `src/components/ExposureCard.tsx`: Belichtungsrechner
  (NPF- und 500-Regel, Sensorformate, Pixelgröße, Dämmerungs-/Mond-Einordnung, ISO- und
  Blendenhinweise; reine Näherung).
- `src/lib/outdoor-status.ts` und `src/components/QuickStatus.tsx`: Schnellstatus „Jetzt
  beobachten?“; reine Regel `deriveQuickStatus` (Alarm, Dunkelheit unter −6°, Bewölkung ab
  80 %, erhöhte Wahrscheinlichkeit ab 15 %, Datenalter über 15 Minuten ohne Aussage).
  `src/lib/live.ts` liefert dafür `probabilityTrend` (Modellwert auf Daten von vor 60 Minuten,
  gleiches Modell 3.0.0, keine neue Prognose). `src/components/LiveRefreshBar.tsx` enthält die
  Aktualisierungsleiste der Live-Ansicht; `OnsetLiveSection` wird erst beim Öffnen des
  Detailbereichs „Zweites Modell“ gemountet (Untertabs und Panels in `src/app/page.tsx`).
- `src/components/SettingsPanel.tsx`: Untertab „Einstellungen“ mit Beobachtungsalarm,
  Bz-Vorwarnung, Systemhinweis, Alarmtest, Wahrscheinlichkeitsschwelle (geteilt mit
  `ValidationTab`) und Standortübersicht mit Wechsel zur Ortsverwaltung unter „Vor Ort“.
  Nachtmodus, Dimmer, Wachhalten und die beiden Alarm-Statusanzeigen bleiben bewusst in der
  ein- und ausblendbaren Outdoor-Leiste.
- `src/lib/version-bump.ts` und `scripts/bump-version.mts`: Aufwandsregel und automatische
  Erhöhung von `package.json`/`package-lock.json` im Deploy-Workflow (Patch bis 99 Zeilen,
  Minor ab 100, Major ab 1000 oder bei Breaking-Marker; `--dry-run` zeigt das Ergebnis nur an).
- `src/lib/app-version.ts`, `src/components/AppVersion.tsx`, `next.config.ts`,
  `src/app/version.json/route.ts`, `src/lib/pwa-update.ts` und
  `src/components/PwaUpdateNotice.tsx`: PWA-Version aus `package.json` (im Deploy automatisch
  nach Aufwand erhöht), Build-ID aus dem auslösenden Commit
  und Bauzeitpunkt; Anzeige in der Fußzeile von Hauptseite und Gegenprobe. Die statische
  `version.json` dient der installierten App als rein lokale Update-Prüfung mit Hinweis und
  „Neu laden“ (nur Standalone-Modus). Das Manifest bleibt ohne Versionsfeld und mit stabilem
  `id`.
- `src/lib/outdoor-settings.ts` und `src/components/OutdoorControls.tsx`: Nachtmodus, Dimmer
  (0–80 %, 10-%-Schritte), Ein-/Ausblenden der Leiste samt Einblenden-Knopf und
  `localStorage`-Zustand, Boot-Skript gegen helles Aufblitzen und kurzes Erscheinen einer
  ausgeblendeten Leiste (in `src/app/layout.tsx`), die lesenden Statusanzeigen für
  Beobachtungsalarm und Bz-Vorwarnung und Bildschirm-Wachhalten über Screen Wake Lock mit
  Wiederanforderung nach Sichtbarkeitswechsel.
- `src/components/ValidationTab.tsx`: liest `public/data/validation-model.json`,
  `validation-oval-satellite-all.json` und `validation-live-operational.json` und zeigt
  Schwellentabelle, Modellvergleich, Oval-Abgleich und operative Prüfung.
- `src/lib/storm-index.ts`, `src/app/sturm/page.tsx`, `src/app/sturm/[slug]/page.tsx`,
  `src/components/StormDetail.tsx`: statische Seiten der Gegenprobe (`/sturm` mit Übersicht,
  `/sturm/<slug>` je Sturm). Die Seiten lesen `public/data/storms/index.json` und
  `public/data/storms/<slug>.json` beim Build; `generateStaticParams` erzeugt alle 179 Seiten.
  Die Übersicht zeigt eine Summentabelle je Stufe und je Stufe eine Tabelle (G1 und G2
  eingeklappt). Diagramme mit `LineChart` (AL beobachtet/Modell, Bz, v, Wahrscheinlichkeit).
- `src/lib/storm-demo.ts` und `src/components/StormDemos.tsx`: Demo-Tab „Beispiele“; leitet aus
  `public/data/storms/2024-10-06.json` (G3) und `2024-10-10.json` (G4) Fokus-Onset, Alarmbeginn,
  Kennzahlen und Diagrammausschnitte ab und lädt die Archivdateien zur Laufzeit. `LineChart`
  unterstützt optionale vertikale Markierungen (`markers`) und eine wählbare Zahl von
  Zeitachsen-Intervallen (`xTicks`).
- `scripts/build-storm-replay.mts`: wählt die Stürme ab Kp 5− (Stufe G1 bis G5) aus GFZ-Kp
  seit 2023, lädt ACE-1-min (MAG, SWEPAM; L1 → Erde mit `(1,5·10⁹ m − 10 R_E)/v`, 5-min-Mittel)
  und Kyoto-AL/Dst, rechnet WINDMI und das Wahrscheinlichkeitsmodell und schreibt
  `public/data/storms/index.json` und die Sturmdateien. Stürme mit zu wenig ACE- oder AL-Daten
  werden übersprungen und im Index unter `skipped` geführt; alte G4/G5-Adressen, die sich
  durch die gemeinsame Auswahlregel geändert haben, stehen unter `aliases`. Die Seite
  `src/components/StormRedirect.tsx` leitet sie auf die neuen Seiten weiter.
- `scripts/build-places.mjs`: erzeugt `public/data/places.json` aus GeoNames (CC BY 4.0):
  `cities5000` weltweit plus alle bewohnten Orte (Feature-Klasse P, Einwohner > 0) aus NO, SE,
  FI, IS, GL, SJ, FO, AX, ohne Dubletten; deutsche Anzeigenamen und Alternativnamen aus
  `alternateNamesV2`, Verwaltungsregionen aus `admin1CodesASCII`. Kompakte Zeilen
  `[Name, Breite, Länge, Land, Admin1-Code, Einwohner, Alternativnamen]` mit Metadaten;
  73.832 Orte, ca. 3,85 MB (ca. 1,57 MB gzip). Cache/Downloads unter `GEONAMES_CACHE`
  (Standard `/tmp/geonames`); Aufruf: `npm run places:build` (benötigt Node 18+ und `unzip`).
- `scripts/build-cgm-grid.mts`: lädt die CGM-Breitentabelle (GEO → CGM, IGRF-14, Bezugsjahr
  2025, 110 km, Nord- und Südhalbkugel ab ±20° Breite, 2,5°-Raster) von NASA OMNIWeb und
  schreibt die statische Tabelle `src/lib/cgm-grid.ts`. Die App fragt zur Laufzeit kein
  OMNIWeb ab; Aufruf: `npm run cgm:build` (Cache unter `/tmp/cgm-grid-cache-2025.json`, nur
  für die Erzeugung).
- `scripts/generate-pwa-icons.mjs`: erzeugt die PWA-Icons in `public/icons/` (ohne
  Bildbibliothek, eigenes PNG-Schreiben): dunkler Nachthimmel mit leuchtendem Polarlicht-Oval
  und warmem Standortpunkt; die maskierbare Variante hält das Motiv in der zentralen
  80-%-Fläche. Aufruf: `npm run icons:build`.
- `scripts/train-probabilistic.mjs`: bisheriges Trainingsskript (Training 2001, Test 2002).
  Das Skript bleibt zur Reproduktion der früheren Zahlen erhalten.
- `scripts/train-probabilistic-long.mjs`: mehrjähriges Training (2001–2019), Validierung
  2020–2021, Test 2022–2024, Vergleich mit Version 2.0.0; schreibt
  `public/data/validation-model.json` und mit `WRITE_MODEL=1` das Modell
  `src/lib/probabilistic-model.json` (Version 3.0.0).
- `scripts/fetch-omni-ace.mts`: baut `omni_YYYY.csv` (ACE-1-min-Echtzeitdaten, auf Erde
  verschoben, 5-min-Mittel) und `al1m_YYYY.csv` (WDC Kyoto `min_ae`) für 2019–2024, weil
  CDAWeb nicht erreichbar war. Aufruf: `node --experimental-strip-types
  scripts/fetch-omni-ace.mts /tmp/omni 2019-2024`.
- `scripts/validate-live.mjs`: Rücktest der Live-Vorhersage auf OMNI-5-min (2002–2004) gegen AL- und
  SML-Onsets; Ausgabe `public/data/validation-live.json`, Bericht `VALIDATION.md`. Gilt für das
  frühere Modell (Training 2001).
- `scripts/compare-sml-al.mjs`: trainiert die SML-Onset-Variante auf 2001 und vergleicht sie mit dem
  AL-Modell auf 2002–2004; Ausgabe `public/data/validation-sml-model.json` und
  `src/lib/probabilistic-model-sml.json` (nicht in der App verwendet).
- `scripts/build-onset-holdout.mjs`: historisches Skript; die v5-Datei wird mit
  `scripts/build_v5_web_report.py` aus dem v5-Trainingsbericht erzeugt. Es extrahiert die aggregierten Holdout- und
  Kalibrierkennzahlen aus `data/reports/phase3/phase3_holdout.json` des Quellprojekts (Pfad
  als Argument), prüft Schwellen, ECE und Reliabilitätswerte gegen `live_models.json` und
  schreibt `public/data/onset-holdout.json` (ohne Rohdaten, Labels oder lokale Pfade).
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
  `public/data/validation-supermag-phase2.json`. Ergebnis: Der kleine Gewinn bleibt in der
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
- `scripts/check-oval-satellite-all.mts`: gleicher Vergleich für alle verfügbaren WIC-Tage
  (2000–2002, 734 ausgewertete Tage, 1 539 677 MLT-Sektoren). Nutzt genäherte Tabellen für die
  AACGM-nach-CGM-Umrechnung (geprüft gegen die exakte 7-Tage-Tabelle: Breite maximal 0,08°,
  MLT maximal 0,04 h Abweichung). Ausgabe `public/data/validation-oval-satellite-all.json`;
  Laufzeit etwa 1–2 Minuten mit warmem Cache.
- `scripts/convert-oval-satellite-coords.mjs`: rechnet die WIC-Grenzen der 7 Tage von AACGM nach
  CGM um (AACGM-v2, IGRF-14); Ausgabe `public/data/validation-oval-satellite-cgm.json`. Die
  Stichprobe, Download- und Parse-Helfer für WIC und OMNI teilen sich die Satellitenskripte in
  `scripts/lib/oval-satellite-data.mjs`.
- `scripts/live-forecast-log.mts`: berechnet die aktuelle Live-Vorhersage mit `getLiveForecast`
  und hängt eine Zeile pro neuem 5-Minuten-L1-Bin an ein JSONL-Protokoll an (Deduplizierung).
- `scripts/evaluate-live-log.mts`: liest das Protokoll, lädt OMNI 5-min und 1-min-AL, bewertet
  jede Vorhersage gegen AL-Onsets (Erdezeit = L1-Bin + geschätzte Laufzeit, nur vollständig von
  OMNI abgedeckte 60-Minuten-Fenster) und schreibt `public/data/validation-live-operational.json`.
- `scripts/validate-ground-substorm.mts`: prüft die Boden-Substurmerkennung gegen AL-Onsets
  (Jahr 2016); liest die INTERMAGNET-Monatsdateien unter `/tmp/ring2016` und OMNI-AL aus
  `/tmp/omni`; schreibt `public/data/validation-ground-substorm.json`.
- `.github/workflows/live-check.yml`: protokolliert alle 15 Minuten auf dem Branch `live-log`
  und wertet täglich aus (Zeitplan 05:41 UTC; manuell per `workflow_dispatch`).
- `scripts/onset-forecast-log.mts`: lädt Modelle und Live-Rohdaten, berechnet die Onset-Kachel
  und hängt eine kompakte Ausgabe an das Archiv an (nur bei Änderung).
- `scripts/evaluate-onset-log.mts`: lädt OMNI 1-min-AL über CDAWeb HAPI (Cache), erkennt Onsets
  und schreibt die rollierende Auswertung nach `public/data/onset-verification.json`.
- `.github/workflows/onset-check.yml`: Onset-Archiv alle 15 Minuten auf Branch `onset-log`,
  tägliche AL-Auswertung (05:47 UTC), Commit der Prüfdatei auf `main`, Deploy-Anstoß.

## Training und Daten neu erzeugen

OMNI-Daten von NASA CDAWeb HAPI (Beispiel 2001; für 2001–2018 analog mit `omni_YYYY.csv`):

```bash
mkdir -p /tmp/omni && cd /tmp/omni
curl -sS "https://cdaweb.gsfc.nasa.gov/hapi/data?id=OMNI_HRO_1MIN&time.min=2001-01-01T00:00:00Z&time.max=2001-12-31T23:59:00Z&parameters=AL_INDEX" -o al1m_2001.csv
curl -sS "https://cdaweb.gsfc.nasa.gov/hapi/data?id=OMNI_HRO_5MIN&time.min=2001-01-01T00:00:00Z&time.max=2001-12-31T23:55:00Z&parameters=BY_GSM,BZ_GSM,flow_speed,Vx,proton_density,T,AL_INDEX" -o omni_2001.csv
cd -
```

Bisheriges Modell (Training 2001, Test 2002):

```bash
node scripts/train-probabilistic.mjs /tmp/omni
node --experimental-strip-types scripts/gem-metrics.mts
```

Aktuelles Modell (Version 3.0.0; Training 2001–2019, Validierung 2020–2021, Test 2022–2024).
Benötigt `omni_YYYY.csv` und `al1m_YYYY.csv` für 2001–2024 sowie die SuperMAG-Onset-Listen
`sml_newell_YYYY.txt` für 2001–2024 in `/tmp/omni`. Für 2001–2018 kommen die Dateien von NASA
CDAWeb HAPI (OMNI_HRO_5MIN/1MIN). CDAWeb war am 19.12.2026 nicht erreichbar; deshalb wurden
2019–2024 so gebaut (ACE-Archiv und Kyoto HAPI, Cache unter `/tmp/omni/ace_daily`):

```bash
node --experimental-strip-types scripts/fetch-omni-ace.mts /tmp/omni 2019-2024
# SuperMAG-Onset-Listen 2019-2024 (Beispiel 2024; für 2019-2023 analog)
for y in 2019 2020 2021 2022 2023 2024; do
  y2=$((y+1))
  curl -sS "https://supermag.jhuapl.edu/lib/services/data.php?service=substorms&downloadtype=substorm_list&user=guest&fmt=ascii&start=${y}-01-01T00:00:00Z&end=${y2}-01-01T00:00:00Z&list=newell" -o /tmp/omni/sml_newell_${y}.txt
done
WRITE_MODEL=1 node scripts/train-probabilistic-long.mjs /tmp/omni   # schreibt auch das Modell
```

Für den Rücktest des früheren Modells zusätzlich AL 2003–2004 und die SML-Onset-Liste von
SuperMAG (Listentyp `newell`):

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

Der vollständige Oval-Abgleich über alle WIC-Tage:

```bash
node --experimental-strip-types scripts/check-oval-satellite-all.mts
```

Das Skript nutzt die WIC-Dateien (EALB/PALB, Version 2) und lädt fehlende OMNI-Tagesdateien
automatisch in den Cache (`/tmp/oval-all`). Für die AACGM-nach-CGM-Umrechnung baut es die
Hilfswerkzeuge (AACGM-v2, IGRF-14) einmalig. Mit warmem Cache dauert der Lauf etwa 1 Minute.

Die Boden-Substurmerkennung wird mit den 1-Minuten-X-Werten (xyzf) der sieben Ring-Stationen
geprüft. Die Daten werden nicht im Repository gespeichert: pro Station und Monat eine Datei
`<code>_2016-MM.csv` über BGS GIN/HAPI laden (`<code>/best-avail/PT1M/xyzf`), z. B. mit
`curl`, unter `/tmp/ring2016` ablegen und dann auswerten:

```bash
node --experimental-strip-types scripts/validate-ground-substorm.mts \
  --ring-dir /tmp/ring2016 --omni-dir /tmp/omni --year 2016
```

Die Gegenprobe der Stürme G1 bis G5 (2023–2026) wird so erzeugt (lädt GFZ-Kp,
ACE-Tagesdateien und Kyoto-AL/Dst, Cache `/tmp/storm-replay`):

```bash
npm run storms:build
```

Die operative Prüfung wird automatisch vom Workflow ausgeführt. Lokal zum Testen:

```bash
node --experimental-strip-types scripts/live-forecast-log.mts --file /tmp/live_predictions.jsonl
node --experimental-strip-types scripts/evaluate-live-log.mts --log /tmp/live_predictions.jsonl
```

Die Onset-Archivprüfung läuft ebenso automatisch (`.github/workflows/onset-check.yml`; manuell
per `workflow_dispatch` mit `mode = log | evaluate | both`). Lokal zum Testen:

```bash
node --experimental-strip-types scripts/onset-forecast-log.mts --file /tmp/onset-archive-test.json
node --experimental-strip-types scripts/evaluate-onset-log.mts \
  --archive /tmp/onset-archive-test.json \
  --models public/models/substorm-onset/live_models.json \
  --cache /tmp/omni-onset-log \
  --out /tmp/onset-verification-test.json
```

Die Workflows brauchen in den Repository-Einstellungen Schreibrechte für `GITHUB_TOKEN`
(Actions → General → Workflow permissions: Read and write), damit sie die Branches `live-log`
und `onset-log` sowie die Auswertungsdateien auf `main` aktualisieren können. Ohne diese Rechte
protokollieren sie nichts. Das Live-Protokoll wächst dauerhaft um etwa 18 MB pro Jahr; das
Onset-Archiv bleibt durch Pruning bei etwa 32 Tagen. Nach einem Commit der Prüfdatei durch den
Workflow stößt dieser `deploy.yml` per `gh workflow run` an, weil Pushes mit `GITHUB_TOKEN`
keine weiteren Workflows starten.

Die Gewichte der Onset-Kachel werden in diesem Repository nicht trainiert. Sie sind der
eingefrorene v5-Stand aus dem Quellprojekt `substorm-onset-forecast` und liegen
unverändert unter `public/models/substorm-onset/` (Herkunft, Feature-Vertrag und Prüfsummen in
[`public/models/substorm-onset/README.md`](public/models/substorm-onset/README.md)).

## Grenzen

- Modelle sind probabilistisch bzw. stark vereinfacht; keine Garantie für einzelne Substürme.
- Der Substurm-Ausblick nennt ein 60-Minuten-Fenster nach Ankunft des Sonnenwinds, keinen genauen
  Onset-Zeitpunkt. Ein Teil der Substürme ist intern ausgelöst (Horton et al. 2003: ca. 40 %).
- WINDMI trifft beobachtete Onsets nur zu etwa 32 % (Adhya et al. 2025) und unterschätzt
  starke AL-Spitzen.
- Onset-Listen verschiedener Verfahren stimmen oft zu weniger als 50 % überein (Lao et al. 2024).
- Das Statistikmodell (Version 3.0.0) ist auf 2001–2019 mit AL-Onsets trainiert. Die Jahre
  2020–2021 dienten nur zur Wahl der Schwelle; getestet wurde auf 2022–2024 gegen AL- und
  SML-Onsets. Bei Schwelle 0,5 werden 27,1 % der AL-Onsets und 28,2 % der SML-Onsets erkannt
  (0,15 bzw. 0,15 Fehlalarm-Episoden pro Tag, Median-Vorlaufzeit 56 min). Tiefere Schwellen
  erhöhen die Trefferquote und die Fehlalarme; die Einzeljahre schwanken zwischen 24,6 % und
  30,0 % erkannten AL-Onsets. Extreme Sonnenstürme sind nur schwach vertreten (der Mai-2024-
  Sturm ist Testjahr); für solche Ereignisse ist das Modell nicht validiert. Für 2019–2024
  stammen Solarwind und AL aus ACE-Echtzeitdaten und WDC Kyoto statt aus OMNI (CDAWeb war
  nicht erreichbar); das ist eine Näherung. Die frühere Prüfung 2002–2004 (Training nur 2001)
  ergab bei Schwelle 0,5 34 % erkannte Onsets; sie beschreibt das frühere Modell. Der
  Offline-Test mit
  SuperMAG-Magnetometerdaten (Phase 1 und 2) verbessert die AUC nur um 0,001–0,004 und senkt bei
  gleichem Alarmvolumen die Fehlalarm-Episoden pro Tag leicht. Er ist nicht in der Live-App
  aktiv; SuperMAG liefert keine Echtzeitdaten.
- Die Onset-Kachel (v5, eingefroren) ist ein eigenes Modell und kein Betriebspunkt. Sie
  zeigt kalibrierte Wahrscheinlichkeiten für 15/30/60 min (LightGBM + XGBoost, 99 Features,
  1-Minuten-Raster) und vergleicht sie zur Orientierung mit dem vorläufigen 5-%-Alarmbudget
  (untere der beiden Modellschwellen); das ist kein amtlicher Alarm und kein operativer
  Betriebspunkt. Trainiert wurde auf SuperMAG-Onsetlisten nach Newell & Gjerloev (2011) bis
  2024-12-31, mit Validierung 2025 und Kalibrierfenster 2025-11 bis 2026-10; das Testfenster
  2026-11 bis 2027-10 ist gesperrt und wurde nicht ausgewertet. Unter 50 % Rohabdeckung im 120-Minuten-Fenster oder unter 50 % gültigen
  IMF-/Plasma-Minuten erscheint keine Zahl; fehlen aktive SOLAR-1-/ACE-Zeilen, bleibt sie ohne
  Aussage (DSCOVR/IMAP nie, Quellen nie gemischt). Die Verschiebung L1 → Erde ist ein flaches
  Ballistikmodell (1,41 Mio. km, 150–2200 km/s, Lag ≤ 180 min) und keine OMNI-Korrektur;
  mehrere Zeilen pro Erde-Minute werden gemittelt. Die Gewichte wurden mit SuperMAG-Labels
  trainiert; die SuperMAG-Nutzungsregeln sind zu beachten (siehe
  `public/models/substorm-onset/README.md`). SuperMAG liefert keine Echtzeitdaten und wird zur
  Laufzeit nie abgefragt. Das Verlaufsarchiv (Branch `onset-log`, ca. 32 Tage) enthält nur
  abgeleitete SWPC-Modellwerte und keine SuperMAG- oder SWPC-Rohdaten; GitHub-Zeitpläne können
  Läufe verzögern oder ausfallen, diese Lücken bleiben sichtbar. Die rückblickende AL-Prüfung
  nutzt verzögertes OMNI (kein Echtzeitdienst) mit der kausalen L1-Erdezeit; anfangs erscheinen
  keine Kennzahlen. Das Monitoring prüft Kalibrierbereich, Quellenwechsel, Revisionen,
  Abdeckung und Eingabe-Plausibilität, aber keine vollständige Eingabe-Drift (Trainings-
  Quantile je Feature fehlen).
- Die operative Prüfung im Tab „Prüfung“ ist ein Protokoll der Live-Vorhersagen. GitHub-Zeitpläne
  können sich verzögern, und die Erdezeit wird aus der geschätzten L1-Laufzeit berechnet; OMNI
  ist auf die Magnetopause verschoben. Die Aussagekraft wächst erst mit vielen Wochen und
  verschiedenen Aktivitätsniveaus.
- Die Gegenprobe der Stürme G1 bis G5 2023–2026 (179 Stürme ab Kp 5−, nach Stufe) nutzt
  ACE-Echtzeitdaten am L1-Punkt statt der OMNI-Historie (CDAWeb war bei der Erstellung nicht
  erreichbar); die Verschiebung auf Erde ist eine Näherung mit (1,5·10⁹ m − 10 R_E)/v. AL und
  Dst sind vorläufige Kyoto-Werte. 4 G1-Stürme mit großen ACE-Lücken sind nicht enthalten.
  Die Stürme liegen außerhalb des Trainingszeitraums; ARV, Korrelation und die
  Wahrscheinlichkeitskennzahlen sind deshalb eine Gegenprobe, keine neue Validierung. Bei G1
  und G2 ist die AL-Schwankung im Fenster klein; ARV und Korrelation streuen dadurch stärker.
- Die Live-Magnetometer (FMI, USGS, INTERMAGNET) sind vorläufig und zeigen die lokale
  magnetische Unruhe (ΔX); sie sind nicht im Wahrscheinlichkeitsmodell. Die Boden-Erkennung
  nutzt einen Ring aus sieben INTERMAGNET-Stationen bei 63–69° geomagnetischer Breite (Alaska
  bis Skandinavien). Im Testjahr 2016 erkannte sie 47,4 % der AL-Onsets innerhalb von ±15 min
  (Korrelation IL–AL 0,74, Median-Zeitversatz 0 min); 65,8 % der Boden-Onsets passten zu einem
  AL-Onset. Die Trefferquote ist begrenzt, weil Asien und die Südhalbkugel fehlen, nur wenige
  Stationen verfügbar sind und einzelne Stationen verspätet oder gar nicht melden. IL ist ein
  Näherungsindex, nicht das globale AL; ein Onset wird erst nach etwa 30 min Bestätigungszeit
  gemeldet und ist keine Vorhersage. Die Daten werden frei mit Quellenangabe genutzt
  (wissenschaftliche, nicht-kommerzielle Anwendung); die Nutzungsbedingungen der Observatorien
  sind zu beachten.
- Das Polarlicht-Oval (Breite/MLT) ist eine statistische Klimatologie für die Nordhalbkugel,
  gesteuert vom WINDMI-Modell-AL (nicht beobachtetem AL) und begrenzt auf 18–650 nT. Es wurde in
  einer Live-Stichprobe gegen NOAA OVATION und an allen 734 Tagen mit gültigen IMAGE-FUV-WIC-
  Grenzen (2000–2002) geprüft (siehe VALIDATION.md). Die Koordinatenumrechnung der WIC-Grenzen
  von AACGM nach CGM nutzt für den vollen Datensatz eine geprüfte Tabellen-Näherung (Fehler in
  der Breite höchstens 0,08°). Südhalbkugel und Zeit nach Oktober 2002 fehlen. Das Oval sagt
  nichts über lokale Sichtbarkeit (Wolken, Tageslicht, Helligkeit).
- Die lokale Sichtbarkeit ist eine Näherung: CGM-Breite und MLT werden aus einer statischen
  Tabelle (Bezugsjahr 2025, 110 km) interpoliert; unter 20° N und auf der Südhalbkugel gilt ein
  Dipol-Fallback. Das ist keine vollständige Feldberechnung. Sonnenhöhe ist eine einfache
  Rechnung, Bewölkung ein Momentwert von Open-Meteo. Sie ist keine Vorhersage für einen Ort und
  ersetzt keine Wettervorhersage. Die Ortssuche nutzt einen GeoNames-Snapshot (Stand
  25.12.2026); Namen und Koordinaten sind ohne Gewähr und werden nicht live abgefragt.
- Himmelsrichtung, Kompass und Fotografie-Fenster sind Näherungen: gerade Peilung zum CGM-Pol
  statt Ausbreitung entlang der Feldlinien, Höhe aus der Ovalentfernung in 120 km Höhe (keine
  Sichtvorhersage), Kompasswerte hängen vom Gerät und seiner Kalibrierung ab. Die Fenster
  nutzen stündliche Open-Meteo-Werte und eine Astronomie-Näherung für Sonne und Mond; sie sind
  keine Minute-für-Minute-Vorhersage und keine Sichtgarantie. Fehlende Stundenwerte werden
  nicht gefüllt; der Mond schließt ein Fenster nicht aus, sondern wird nur als Störfaktor
  markiert. Gespeicherte Orte (max. 5) und Einstellungen liegen nur lokal im Browser.
- Der Beobachtungsalarm ist eine lokale Hilfe ohne Push: Er löst nur im geöffneten, sichtbaren
  Tab aus, höchstens einmal pro zusammenhängender „Jetzt beobachten“-Phase, und verpasste
  Phasen werden nicht nachgemeldet. Der optionale Systemhinweis nutzt die Notification API
  über eine Service-Worker-Registrierung (`registration.showNotification`, mit
  Konstruktor-Fallback auf Desktop-Browsern), fragt die Freigabe erst per Knopfdruck ab und
  wird nur lokal angezeigt, solange die Seite offen ist. Der dafür bei Bedarf registrierte
  Service Worker cached keine Seiten und speichert nichts. Ton (Web Audio), Vibration und
  Systemhinweis hängen von Browser, Gerät und Freigaben ab. Schalter und
  Wahrscheinlichkeitsschwelle stehen im Untertab „Einstellungen“ und werden lokal im Browser
  gespeichert (`substorm-alert-v1`); ausgelöster Zustand und Zeitpunkt der letzten Auslösung
  werden nicht gespeichert. Nach dem Neuladen kann ein weiterhin aktiver Alarm erneut
  auslösen; Ton gibt der Browser erst nach der ersten Berührung frei. Der Systemhinweis wird
  nur wiederhergestellt, wenn die Browser-Freigabe weiter besteht. Die Live-Untertabs ordnen nur
  vorhandene Karten; das
  zweite Modell (v5) bleibt ein zusätzliches, eingefrorenes Modell und ersetzt nicht das
  Hauptmodell 60-Minuten-Modell 3.0.0.
- Der Schnellstatus ist nur eine Zusammenfassung vorhandener Werte und keine neue Vorhersage.
  Er nutzt die 60-Minuten-Wahrscheinlichkeit des Modells 3.0.0 (nicht die v5-Onset-Kachel),
  die gewählte Schwelle, Sonnenhöhe und aktuelle Bewölkung am Standort aus „Lokale
  Sichtbarkeit“ (Standard Helsinki, änderbar per Eingabe oder Browser-Standort). Wolken sind
  ein Momentwert von Open-Meteo, keine Prognose; Bewölkung ab 80 % und Sonnenhöhe ab −6°
  sperren das Fenster. Fehlende Werte, ungültige Koordinaten oder Solarwind-Daten älter als
  15 Minuten führen zu „Bereit halten“ oder „Keine Aussage“, nie zu „Jetzt beobachten“.
  Nachtmodus und Dimmer ändern nur die Anzeige dieser Seite; der Dimmer dunkelt nicht die
  Systemhelligkeit. „Bildschirm wach halten“ funktioniert nur bei sichtbarem Tab,
  unterstütztem Browser und kann vom Browser oder Betriebssystem abgelehnt werden; es erhöht
  den Akkuverbrauch.
