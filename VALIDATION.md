# Prüfung der Live-Vorhersage gegen SML-/AL-Daten, NOAA OVATION und Satellitengrenzen

Diese Datei dokumentiert die Prüfung des Wahrscheinlichkeitsmodells, des Polarlicht-Ovals und
der Live-Datenquellen. **Aktueller Stand:** Das Wahrscheinlichkeitsmodell hat Version 3.0.0
(Training 2001–2019, Validierung 2020–2021 nur zur Schwellenwahl, Test 2022–2024; Abschnitt
„Aktuelles Modell“). Das Oval wurde an allen 734 Tagen mit gültigen IMAGE-FUV-WIC-Grenzen
geprüft (Abschnitt „Oval gegen IMAGE FUV WIC: alle verfügbaren Tage“). Die Live-Vorhersage wird
im Betrieb protokolliert und täglich ausgewertet (Abschnitt „Operative Prüfung“). Außerdem gibt
es eine Ground-Substurmerkennung mit einem Ring aus Magnetometern auf einem Breitengrad
(Abschnitt „Bodenbasierte Substurmerkennung mit einem Breitengrad-Ring“). Die Abschnitte zu
Version 2.0.0 (Training 2001–2013, Test 2016–2018), zum Rücktest 2002–2004 und zur
7-Tage-Oval-Stichprobe beschreiben frühere Modelle (Version 1.0.0 und 2.0.0) und bleiben als
frühere Prüfung erhalten.

**Überblick aktuelle Zahlen (Schwelle 0,5):**

- Modell Version 3.0.0, Test 2022–2024 (315 420 Schritte, Basisrate 13,7 % AL / 14,2 % SML):
  ROC-AUC 0,802 (AL) bzw. 0,803 (SML); Brier 0,0998 (AL); 27,1 % der AL-Onsets und 28,2 % der
  SML-Onsets erkannt; 0,148 (AL) bzw. 0,151 (SML) Fehlalarm-Episoden pro Tag; Median-Vorlaufzeit
  56 min. Auf denselben Testjahren erreicht Version 2.0.0 AUC 0,799 (AL), 25,5 % erkannte
  AL-Onsets und 0,129 Fehlalarme pro Tag.
- Schwellen 0,2–0,6 (Version 3.0.0): 61,1 % bis 21,0 % erkannte AL-Onsets, 0,62 bis 0,095
  Fehlalarme pro Tag.
- Daten 2019–2024: CDAWeb war nicht erreichbar; Solarwind aus ACE-Echtzeitdaten, AL aus WDC
  Kyoto (Näherung, siehe „Aktuelles Modell“).
- Frühere Version 2.0.0, Test 2016–2018 (315 501 Schritte, Basisrate 14,8 %): ROC-AUC 0,840
  (AL) bzw. 0,822 (SML); Brier 0,0997 (AL); 31,7 % der AL-Onsets und 29,3 % der SML-Onsets
  erkannt; 0,21 (AL) bzw. 0,17 (SML) Fehlalarm-Episoden pro Tag; Median-Vorlaufzeit 56 min.
- Oval gegen IMAGE FUV WIC an 734 Tagen (1 539 677 Sektoren): äquatorwärts −5,1° (MAE 5,3°),
  polwärts +1,4° (MAE 2,9°), Breite +6,6°; gegen die diffuse Modellgrenze (m = 2) äquatorwärts
  −1,9° (MAE 2,9°).
- Früheres Modell (Training 2001), Rücktest 2002–2004: 34,0 % (AL) bzw. 34,1 % (SML) der Onsets
  erkannt, 0,31 bzw. 0,27 Fehlalarm-Episoden pro Tag, AUC 0,818 (AL) und 0,803 (SML).
- Operative Prüfung: Workflow und Auswertung sind eingebaut und lokal getestet; auf GitHub
  müssen sie noch laufen. Bis genügend Vorhersagen vorliegen, zeigt die App keine Kennzahlen.
- Boden-Substurmerkennung (Breitengrad-Ring, 7 Stationen, 63–69° geomagnetische Breite), Test
  2016 gegen AL-Onsets: 47,4 % der AL-Onsets innerhalb von ±15 min erkannt (758/1 600),
  65,8 % der Boden-Onsets passen zu einem AL-Onset (757/1 151), Median-Zeitversatz 0 min,
  Korrelation IL–AL 0,74. Unabhängig vom Wahrscheinlichkeitsmodell.
- Gegenprobe Stürme G1–G5 2023–2026 (179 Stürme ab Kp 5−, nach Stufe): WINDMI am
  zuverlässigsten bei G2/G3 (Median-ARV 0,83/0,82, Median-r 0,68/0,66, ARV ≤ 1 bei 67 %/72 %),
  bei G1 schwächer (Median-ARV 0,98, 52 %), bei G4/G5 unzuverlässig (G4 Median 0,83 mit
  Ausreißern bis 2,67; G5 5,28, Mai 2024 −6089 statt −3338 nT). Wahrscheinlichkeitsmodell
  (Version 3.0.0): Median-AUC 0,72–0,77 bei G1–G4 (je Sturm 0,45–0,96), Trefferquote Median
  30–59 %, Alarmzeit Median 3–15 h (G1–G4) und 53 h (G5). Abschnitt „Gegenprobe: Stürme G1–G5
  (2023–2026)“.

## Aktuelles Modell (Version 3.0.0): Training 2001–2019, Test 2022–2024

Version 3.0.0 nutzt dieselben 10 Solarwind-Merkmale und dieselbe logistische Regression wie
Version 2.0.0, ist aber auf 19 Jahre (Sonnenzyklen 23 und 24) trainiert. Die zeitliche Trennung
bleibt streng:

- **Training:** 2001–2019 (1 997 503 5-Minuten-Beispiele, Basisrate 13,24 %).
- **Validierung:** 2020–2021 (210 434 Beispiele, Basisrate 9,36 %) nur zur Wahl der Schwelle
  für gleiches Alarmvolumen; keine Anpassung der Gewichte.
- **Test:** 2022–2024 (315 420 Beispiele, Basisrate 13,70 % AL / 14,16 % SML) außerhalb des
  Trainings; auch die SML-Onset-Liste von SuperMAG wird als zweite Zielgröße ausgewertet.
- **Entscheidung:** Version 3.0.0 ersetzt Version 2.0.0, weil sie auf dem Test nicht schlechter
  ist (Regel im Skript: ROC-AUC höchstens 0,005 niedriger, Trefferquote auf Onset-Ebene
  höchstens 2 Prozentpunkte niedriger, jeweils AL bei Schwelle 0,5). Gemessen: AUC-Differenz
  +0,0023, Trefferquoten-Differenz +1,57 Prozentpunkte.
- **Daten:** 2001–2018 aus OMNI (NASA CDAWeb HAPI: OMNI_HRO_5MIN und OMNI_HRO_1MIN). CDAWeb war
  am 19.12.2026 aus der Arbeitsumgebung nicht erreichbar. Für 2019–2024 wurde der Solarwind
  deshalb aus ACE-1-Minuten-Echtzeitdaten gebaut (NOAA-SWPC-Archiv über NASA Solarsoft, jede
  Minute mit `(1,5·10⁹ m − 10 R_E)/v` auf Erde verschoben, 5-Minuten-Mittel, Lücken ≤ 30 min
  vorwärts gefüllt); AL für 2019–2024 stammt aus WDC Kyoto HAPI `min_ae` (1-min, vorläufig,
  praktisch vollständig). Die SuperMAG-Onset-Listen (Newell & Gjerloev 2011) liegen für
  2001–2024 vor. Mit ACE-Daten belegte 5-Minuten-Bins: 2019 92,8 %, 2020 86,9 %, 2021 85,8 %,
  2022 83,2 %, 2023 86,4 %, 2024 90,6 %. Die Mischung aus OMNI (bis 2018) und ACE/Kyoto (ab
  2019) sowie die genäherte Zeitverschiebung auf Erde statt auf die Magnetopause sind eine
  Einschränkung; die Ergebnisse sind deshalb eine Näherung. Skript:
  `scripts/fetch-omni-ace.mts`.

**Gewichte (standardisierte Merkmale) und Bias (Version 3.0.0):**

| Merkmal | Gewicht |
| --- | ---: |
| newell_30 | +0,2274 |
| newell_60 | −0,0828 |
| newell_120 | −0,1133 |
| newell_240 | +0,1582 |
| bz_south_60 | +0,7916 |
| bz_south_180 | −0,0845 |
| v_60 | +0,9422 |
| logn_60 | +0,3304 |
| newell_trend | +0,0835 |
| bt_60 | −0,0132 |
| Bias | −2,3447 |

Die Vorzeichen sind wie bei Version 2.0.0 physikalisch plausibel: Südwärts gerichtetes IMF,
hohe Geschwindigkeit und hohe Dichte erhöhen die Wahrscheinlichkeit.

**Test 2022–2024 gesamt, Schwelle 0,5 (Version 3.0.0 gegen 2.0.0):**

| Modell | Liste | AUC | Brier | TPR | FPR | Präzision | TSS | erkannte Onsets | Fehlalarm-Episoden/Tag | Vorlaufzeit Median |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 3.0.0 (Training 2001–2019) | AL | 0,8015 | 0,0998 | 17,2 % | 1,80 % | 60,2 % | 0,154 | 27,1 % (1070/3948) | 0,148 | 56 min |
| 3.0.0 (Training 2001–2019) | SML | 0,8030 | 0,1026 | 16,6 % | 1,81 % | 60,3 % | 0,148 | 28,2 % (1254/4448) | 0,151 | 56 min |
| 2.0.0 (Training 2001–2013) | AL | 0,7992 | 0,1003 | 16,2 % | 1,68 % | 60,5 % | 0,145 | 25,5 % (1008/3948) | 0,129 | 56 min |
| 2.0.0 (Training 2001–2013) | SML | 0,8008 | 0,1033 | 15,8 % | 1,68 % | 60,7 % | 0,141 | 26,5 % (1179/4448) | 0,134 | 56 min |

Bei fester Schwelle 0,5 warnt Version 3.0.0 etwas häufiger (1 026,2 h gegenüber 966,2 h), erkennt
dadurch mehr Onsets und erzeugt etwas mehr Fehlalarm-Episoden. Die Rangordnungsgüte (AUC) ist
leicht höher, der Brier-Score etwas besser.

**Gleiches Alarmvolumen:** Die Schwelle von Version 3.0.0 wurde auf den Validierungsjahren
2020–2021 so gewählt, dass sie dieselbe Zahl Alarm-Schritte erzeugt wie Version 2.0.0 bei
Schwelle 0,5. Sie liegt bei 0,5160 und wurde unverändert auf den Test angewandt:

| Vergleich bei gleichem Alarmvolumen (Test 2022–2024) | 2.0.0 (Schwelle 0,5) | 3.0.0 (Schwelle 0,5160) |
| --- | ---: | ---: |
| Erkannte AL-Onsets | 25,5 % (1008/3948) | 26,0 % (1028/3948) |
| Erkannte SML-Onsets | 26,5 % (1179/4448) | 27,1 % (1206/4448) |
| Fehlalarm-Episoden/Tag AL | 0,129 | 0,136 |
| Fehlalarm-Episoden/Tag SML | 0,134 | 0,138 |
| Brier AL | 0,1003 | 0,0998 |
| Vorlaufzeit Median | 56 min | 56 min |

Bei gleichem Alarmvolumen erkennt Version 3.0.0 etwas mehr Onsets und hat einen leicht
besseren Brier-Score; die Fehlalarm-Episoden pro Tag sind fast gleich. Der Unterschied ist klein.

**Ergebnis je Testjahr (Version 3.0.0, Schwelle 0,5, AL / SML):**

| Jahr | AUC AL | AUC SML | Basisrate AL | erkannte AL-Onsets | erkannte SML-Onsets | Fehlalarm-Episoden/Tag AL |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 2022 | 0,790 | 0,784 | 15,4 % | 27,4 % (405/1481) | 26,4 % (474/1793) | 0,137 |
| 2023 | 0,792 | 0,793 | 14,3 % | 24,6 % (339/1379) | 26,8 % (404/1506) | 0,206 |
| 2024 | 0,819 | 0,827 | 11,4 % | 30,0 % (326/1088) | 32,8 % (376/1148) | 0,101 |

Die Einzeljahre schwanken weniger als bei Version 2.0.0; 2024 war ruhiger (niedrigere Basisrate).

**Schwellenabhängigkeit (Test 2022–2024 gesamt, Version 3.0.0):**

| Schwelle | TPR AL | FPR AL | Präzision AL | erkannte AL-Onsets | Fehlalarme/Tag AL | TPR SML | FPR SML | erkannte SML-Onsets | Fehlalarme/Tag SML | Vorlaufzeit Median |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0,2 | 44,5 % | 9,63 % | 42,3 % | 61,1 % | 0,620 | 44,6 % | 9,43 % | 62,3 % | 0,600 | 57 min |
| 0,3 | 31,2 % | 5,12 % | 49,2 % | 45,7 % | 0,410 | 31,0 % | 5,03 % | 47,6 % | 0,372 | 57 min |
| 0,4 | 23,1 % | 2,97 % | 55,2 % | 35,6 % | 0,260 | 22,5 % | 2,95 % | 36,6 % | 0,256 | 56 min |
| 0,5 | 17,2 % | 1,80 % | 60,2 % | 27,1 % | 0,148 | 16,6 % | 1,81 % | 28,2 % | 0,151 | 56 min |
| 0,6 | 12,9 % | 1,13 % | 64,5 % | 21,0 % | 0,095 | 12,5 % | 1,13 % | 21,9 % | 0,090 | 56 min |

**Validierung 2020–2021 (nur Schwellenwahl, Schwelle 0,5):** AL AUC 0,818, Brier 0,0739,
12,2 % der Onsets erkannt, 0,077 Fehlalarm-Episoden pro Tag; SML AUC 0,808, 11,6 % erkannt,
0,057 Fehlalarm-Episoden pro Tag. Version 2.0.0 erreicht dort AL AUC 0,816 und 11,4 %.

**Reproduktion:**

```bash
# CDAWeb war nicht erreichbar: 2019-2024 aus ACE und Kyoto bauen
node --experimental-strip-types scripts/fetch-omni-ace.mts /tmp/omni 2019-2024
WRITE_MODEL=1 node scripts/train-probabilistic-long.mjs /tmp/omni
```

Das Training schreibt `src/lib/probabilistic-model.json` und `public/data/validation-model.json`
(Laufzeit etwa 4 Minuten). Es braucht `omni_YYYY.csv`, `al1m_YYYY.csv` und
`sml_newell_YYYY.txt` für 2001–2024 in `/tmp/omni`.

## Frühere Version 2.0.0 (Training 2001–2013, Test 2016–2018)

Die folgenden Zahlen dokumentieren Version 2.0.0, die bis Dezember 2026 im Einsatz war. Sie
wurden mit denselben 10 Solarwind-Merkmalen und derselben logistischen Regression wie bisher,
aber auf 13 Jahren trainiert. Die zeitliche Trennung ist streng:

- **Training:** 2001–2013 (1 366 787 5-Minuten-Beispiele, Basisrate 13,18 %; OMNI 5-min,
  Onsets aus 1-min-AL nach Newell & Gjerloev 2011).
- **Validierung:** 2014–2015 (210 142 Beispiele, Basisrate 13,24 %) nur zur Wahl der Schwelle
  für gleiches Alarmvolumen; keine Anpassung der Gewichte.
- **Test:** 2016–2018 (315 501 Beispiele, Basisrate 14,80 %) außerhalb des Trainings; auch die
  SML-Onset-Liste von SuperMAG wird als zweite Zielgröße ausgewertet.
- **Kontrolle:** Das frühere Modell reproduziert auf 2001 exakt seine gespeicherten Werte
  (Brier 0,0920, TPR 18,69 %, FPR 1,75 %). Die Merkmalsberechnung ist unverändert.
- **Entscheidung:** Das neue Modell ersetzt das frühere, weil es auf dem Test nicht deutlich
  schlechter ist (Regel im Skript: ROC-AUC höchstens 0,005 niedriger, Trefferquote auf
  Onset-Ebene höchstens 2 Prozentpunkte niedriger, jeweils AL bei Schwelle 0,5). Gemessen:
  AUC-Differenz −0,0004, Trefferquoten-Differenz +9,2 Prozentpunkte.

**Gewichte (standardisierte Merkmale) und Bias:**

| Merkmal | Gewicht |
| --- | ---: |
| newell_30 | +0,2174 |
| newell_60 | −0,0779 |
| newell_120 | −0,1175 |
| newell_240 | +0,1419 |
| bz_south_60 | +0,7977 |
| bz_south_180 | −0,0504 |
| v_60 | +0,9823 |
| logn_60 | +0,3430 |
| newell_trend | +0,0858 |
| bt_60 | −0,0198 |
| Bias | −2,3598 |

Die Vorzeichen sind physikalisch plausibel: Südwärts gerichtetes IMF, höhere Geschwindigkeit
und Dichte erhöhen die Wahrscheinlichkeit; die Vorzeichen sind wie beim früheren Modell.

**Test 2016–2018 gesamt, Schwelle 0,5 (neues gegen früheres Modell):**

| Modell | Liste | AUC | Brier | TPR | FPR | Präzision | TSS | erkannte Onsets | Fehlalarm-Episoden/Tag | Vorlaufzeit Median |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Neu (2001–2013) | AL | 0,840 | 0,0997 | 18,1 % | 1,96 % | 61,5 % | 0,161 | 31,7 % (1356/4282) | 0,213 | 56 min |
| Neu (2001–2013) | SML | 0,822 | 0,1219 | 15,4 % | 1,89 % | 64,3 % | 0,135 | 29,3 % (1689/5758) | 0,172 | 56 min |
| Früher (2001) | AL | 0,841 | 0,1020 | 10,9 % | 0,97 % | 66,0 % | 0,099 | 22,5 % (962/4282) | 0,155 | 48 min |
| Früher (2001) | SML | 0,823 | 0,1250 | 9,1 % | 0,96 % | 67,8 % | 0,081 | 20,5 % (1178/5758) | 0,128 | 48 min |

Die Rangordnungsgüte (AUC) ist praktisch gleich; der Brier-Score des neuen Modells ist etwas
besser. Bei fester Schwelle 0,5 warnt das neue Modell häufiger (1 141,5 h gegenüber 640,5 h) und
erkennt dadurch mehr Onsets, erzeugt aber auch mehr Fehlalarm-Episoden.

**Gleiches Alarmvolumen:** Die Schwelle des neuen Modells wurde auf den Validierungsjahren
2014–2015 so gewählt, dass es dieselbe Zahl Alarm-Schritte erzeugt wie das frühere Modell bei
Schwelle 0,5. Sie liegt bei 0,602385 und wurde unverändert auf den Test angewandt:

| Vergleich bei gleichem Alarmvolumen (Test 2016–2018) | Früher (Schwelle 0,5) | Neu (Schwelle 0,6024) |
| --- | ---: | ---: |
| Erkannte AL-Onsets | 22,5 % (962/4282) | 21,3 % (913/4282) |
| Erkannte SML-Onsets | 20,5 % (1178/5758) | 19,6 % (1126/5758) |
| Fehlalarm-Episoden/Tag AL | 0,155 | 0,133 |
| Fehlalarm-Episoden/Tag SML | 0,128 | 0,115 |
| Brier AL | 0,1020 | 0,0997 |
| Vorlaufzeit Median | 48 min | 51 min |

Bei gleichem Alarmvolumen hat das neue Modell etwas weniger Fehlalarme, das frühere eine leicht
höhere Trefferquote. Der Unterschied ist klein; die AUC ist identisch.

**Ergebnis je Testjahr (neues Modell, Schwelle 0,5, AL / SML):**

| Jahr | AUC AL | AUC SML | Basisrate AL | erkannte AL-Onsets | erkannte SML-Onsets | Fehlalarm-Episoden/Tag AL |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 2016 | 0,829 | 0,813 | 16,6 % | 34,4 % | 32,5 % | 0,238 |
| 2017 | 0,841 | 0,821 | 17,1 % | 36,1 % | 33,9 % | 0,274 |
| 2018 | 0,842 | 0,823 | 10,8 % | 20,2 % | 17,4 % | 0,126 |

Die Einzeljahre schwanken deutlich; 2018 war ruhiger (niedrigere Basisrate) und schwerer.

**Schwellenabhängigkeit (Test 2016–2018 gesamt):**

| Schwelle | TPR AL | FPR AL | Präzision AL | erkannte AL-Onsets | Fehlalarme/Tag AL | TPR SML | FPR SML | erkannte SML-Onsets | Fehlalarme/Tag SML | Vorlaufzeit Median |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0,2 | 60,2 % | 13,5 % | 43,6 % | 74,4 % | 0,666 | 54,5 % | 12,9 % | 70,6 % | 0,558 | 57 min |
| 0,3 | 40,9 % | 6,61 % | 51,8 % | 57,9 % | 0,473 | 35,8 % | 6,34 % | 54,1 % | 0,407 | 57 min |
| 0,4 | 27,2 % | 3,46 % | 57,7 % | 43,7 % | 0,297 | 23,6 % | 3,30 % | 40,2 % | 0,257 | 56 min |
| 0,5 | 18,1 % | 1,96 % | 61,5 % | 31,7 % | 0,213 | 15,4 % | 1,89 % | 29,3 % | 0,172 | 56 min |
| 0,6 | 11,1 % | 1,03 % | 65,2 % | 21,5 % | 0,133 | 9,3 % | 1,02 % | 19,7 % | 0,118 | 51 min |

**Validierung 2014–2015 (nur Schwellenwahl, Schwelle 0,5):** AL AUC 0,825, Brier 0,0942,
29,8 % der Onsets erkannt, 0,20 Fehlalarm-Episoden pro Tag; SML AUC 0,817, 29,9 % erkannt,
0,16 Fehlalarm-Episoden pro Tag. Das neue Modell ist dort ebenfalls besser als das frühere
(Trefferquote 29,8 % gegenüber 23,6 % bei AL; AUC 0,825 gegenüber 0,825).

**Reproduktion:** `WRITE_MODEL=1 node scripts/train-probabilistic-long.mjs /tmp/omni` schreibt
`src/lib/probabilistic-model.json` und `public/data/validation-model.json` (Laufzeit etwa
3 Minuten). Der Testlauf braucht `omni_YYYY.csv`, `al1m_YYYY.csv` und `sml_newell_YYYY.txt`
für 2001–2018 in `/tmp/omni`.

## Oval gegen IMAGE FUV WIC: alle verfügbaren Tage (2000–2002)

Der Vergleich aus dem 7-Tage-Abschnitt (unten) wurde auf alle Tage mit gültigen WIC-Grenzen
ausgedehnt. Methode, Modell und Metriken sind gleich: WINDMI mit nominellen Parametern und 7 h
Vorgeschichte aus 5-Minuten-OMNI (gleitendes Fenster), Feldstein-Starkov-Oval aus dem
Modell-AL (auf 18–650 nT begrenzt), Vergleich in CGM. Abweichung = Satellit minus Modell in
Grad MLAT; positiv heißt: Satellit liegt weiter polwärts oder ist breiter.

**Umfang:** 774 Tage mit WIC-Dateien, davon **734 Tage ausgewertet** (2000-05-03 bis
2002-10-31), 171 311 ausgewertete Zeitpunkte, 1 539 677 gültige MLT-Sektoren. 207 909 Zeilen
ohne gültige beidseitige Grenze wurden ausgeschlossen; 3 Zeilen hatten keine 7-h-Vorgeschichte.
An 1 462 Zeitpunkten wurde das Modell-AL auf 650 nT begrenzt.

**Ergebnis gesamt (CGM):**

| Größe | Satellit | Modell | Abweichung (Bias) | MAE | RMSE |
| --- | ---: | ---: | ---: | ---: | ---: |
| Äquatorwärtige Grenze (Hauptoval, m = 1) | 63,2° | 68,3° | −5,1° | 5,3° | 6,0° |
| Polwärtige Grenze | 74,6° | 73,1° | +1,4° | 2,9° | 3,6° |
| Breite (Hauptoval) | 11,4° | 4,8° | +6,6° | 6,7° | 7,7° |
| Äquatorwärtige Grenze gegen diffuses Polarlicht (m = 2) | 63,2° | 65,1° | −1,9° | 2,9° | 3,7° |
| Breite bis zur diffusen Grenze (m = 2) | 11,4° | 8,1° | +3,3° | 4,1° | 5,3° |

Gegen die Modellgrenze des diffusen Polarlichts sinkt der äquatorwärtige Bias von −5,1° auf
−1,9° (MAE 5,3° auf 2,9°).

**Nach Aktivität (beobachtetes OMNI-AL):**

| Klasse | Zeiten | Sektoren | AL beobachtet / Modell | Δ äquatorwärts (MAE) | Δ polwärts (MAE) | Δ diffus (MAE) |
| --- | ---: | ---: | --- | ---: | ---: | ---: |
| Aktiv (AL ≤ −100 nT) | 72 273 | 730 692 | −268,4 / −152,7 nT | −6,0° (6,0°) | +0,7° (2,7°) | −2,6° (3,2°) |
| Ruhig (AL > −100 nT) | 99 038 | 808 985 | −34,9 / −53,4 nT | −4,4° (4,6°) | +2,1° (3,0°) | −1,3° (2,6°) |

**Nach MLT-Bereich:**

| MLT-Bereich | Sektoren | Δ äquatorwärts (MAE) | Δ polwärts (MAE) | Δ diffus (MAE) |
| --- | ---: | ---: | ---: | ---: |
| 00–06 (Nacht) | 602 720 | −5,1° (5,2°) | +0,5° (2,7°) | −2,1° (2,6°) |
| 06–12 (Morgen) | 205 830 | −5,8° (6,0°) | +3,0° (3,7°) | −0,2° (2,5°) |
| 12–18 (Tag) | 203 350 | −4,8° (4,9°) | +2,1° (2,7°) | −0,8° (2,8°) |
| 18–24 (Abend) | 527 777 | −5,1° (5,3°) | +1,7° (2,8°) | −2,8° (3,4°) |

**Nach Jahr und Monat:** 2000: 492 560 Sektoren, äquatorwärts −5,3° (MAE 5,4°);
2001: 673 116 Sektoren, −5,1° (5,2°); 2002: 374 001 Sektoren, −5,1° (5,3°). Der Monatsbias
(äquatorwärts) liegt zwischen −7,2° (Oktober 2002) und −2,2° (Juni 2002). Die Richtung ist über
alle Jahre stabil.

**WINDMI-AL im Vergleich:** Beobachtet −133,4 nT, Modell −95,3 nT; Modell minus beobachtet:
Bias +38,1 nT, MAE 77,3 nT, RMSE 136,8 nT. Bei aktiven Zeiten ist das Modell im Mittel
115,7 nT schwächer (positiver), bei ruhigen 18,5 nT zu negativ. Das Oval folgt dem Modell-AL.

**Koordinaten und Näherung:** Die WIC-Grenzen liegen in AACGM vor und werden nach CGM
umgerechnet. Die exakte Umrechnung pro Punkt kostet 5–40 ms; bei Millionen Punkten wäre das
mehrere Stunden Rechenzeit. Der volle Lauf nutzt deshalb Tabellen (CGM-Breite: Jahrestafeln
2000–2002, 0,5°-Raster × 24 MLT-Bins; CGM-MLT: Stundenraster × 7 Breiten × 24 Bins) mit
linearer Interpolation. Gegen die exakte 7-Tage-Tabelle (59 808 Grenzpunkte) beträgt der
Fehler: Breite im Mittel 0,017°, maximal 0,079°; MLT im Mittel 0,008 h, maximal 0,039 h. Die
Gegenprobe mit der Näherung auf den 7 Tagen reproduziert die Fallzahlen exakt (3 167 Zeilen,
29 904 Sektoren) und weicht bei den Kennzahlen um höchstens 0,1° ab (äquatorwärts −5,4° statt
−5,3°). Die AACGM-Baseline über alle Tage: äquatorwärts −4,9° (MAE 5,1°), polwärts +1,6°
(2,9°), Breite +6,5°, diffus −1,7° (2,7°). Die Korrektur CGM minus AACGM ändert den
äquatorwärtigen Bias um −0,2° und die MAE um +0,2°; die Aussagen bleiben gleich.

**Grenzen:** Die WIC-Auswertung liefert nicht zu jedem Zeitpunkt und nicht in jedem MLT-Bin
eine Grenze. Es fehlen die Südhalbkugel, Jahre nach Oktober 2002 und eine operationelle
Live-Grenze. WIC ist eine Luminiszenzgrenze und schließt diffuses Polarlicht ein; der Rest
von etwa 2° bei aktiven Zeiten misst Modell plus Definitionsunterschied.

**Reproduktion:** `node --experimental-strip-types scripts/check-oval-satellite-all.mts`
schreibt `public/data/validation-oval-satellite-all.json` (Laufzeit etwa 1 Minute mit warmem
Cache unter `/tmp/oval-all`; WIC- und OMNI-Dateien sowie die AACGM/IGRF-Werkzeuge werden bei
Bedarf automatisch geladen bzw. gebaut).

## Operative Prüfung der Live-Vorhersage

Die App speichert ihre Live-Vorhersage im Betrieb, damit sie später mit beobachteten
AL-Onsets verglichen werden kann. Das läuft ohne externen Dienst über GitHub Actions:

- `.github/workflows/live-check.yml` läuft alle 15 Minuten (Protokoll) und täglich um 05:41 UTC
  (Auswertung), manuell per `workflow_dispatch` mit `mode` = `log`, `evaluate` oder `both`.
- `scripts/live-forecast-log.mts` nutzt `getLiveForecast` aus `src/lib/live.ts`, also dieselbe
  Rechnung wie die App. Pro neuem 5-Minuten-L1-Bin wird eine Zeile an
  `live_predictions.jsonl` angehängt (Deduplizierung über den Bin-Zeitpunkt; defekte Zeilen
  werden verworfen; atomares Schreiben). Felder: `bin`, `loggedAt`, `p`, `percent`, `bz`, `v`,
  `n`, `delayMinutes`, `modelVersion`.
- Das Protokoll liegt auf dem separaten Branch `live-log`, damit häufige Commits nicht den
  Pages-Build auslösen. Der Workflow braucht Schreibrechte für `GITHUB_TOKEN`.
  **Hinweis:** Nach dem Push muss `.github/workflows/live-check.yml` einmal manuell
  gestartet werden (GitHub → Actions → „Live forecast check“ → „Run workflow“). Dafür
  braucht `GITHUB_TOKEN` Schreibrechte (`contents: write`, `actions: write`); diese sind im Workflow gesetzt,
  und in den Repository-Einstellungen muss Actions Schreibzugriff erlaubt sein
  (Settings → Actions → General → Workflow permissions).
- `scripts/evaluate-live-log.mts` lädt OMNI 5-min und 1-min-AL (CDAWeb HAPI), bestimmt AL-Onsets
  nach Newell & Gjerloev (2011) wie in `validate-live.mjs` und bewertet nur Vorhersagen, deren
  60-Minuten-Fenster vollständig von OMNI abgedeckt ist (5-min-Reihe bis Fensterende, 1-min-AL
  bis 30 min nach Fensterende). Erdezeit = L1-Bin + gespeicherte Laufzeit (auf volle Minuten
  gerundet). Standardmäßig zählen nur Einträge der aktuellen Modellversion (`--all-models` hebt
  das auf).
- Kennzahlen: ROC-AUC, Brier, TPR, FPR, Präzision, TSS, Alarmstunden, Onset-Trefferquote,
  Median-Vorlaufzeit, Fehlalarm-Episoden pro Tag, Schwellen 0,2–0,6, Monatswerte und
  Abdeckungsanteil. Ausgabe: `public/data/validation-live-operational.json`; bei weniger als
  12 bewertbaren Vorhersagen Status `too_few_predictions` und keine Kennzahlen.
- Die Auswertungsdatei wird nur bei Änderung auf `main` committet. Pushes mit `GITHUB_TOKEN`
  lösen keine anderen Workflows aus; der Workflow fordert deshalb den Pages-Deploy per
  `gh workflow run deploy.yml` an (nicht fatal, falls das fehlschlägt).

**Lokale Tests (18.12.2026):**

- Protokollskript gegen Live-SWPC: Eintrag für den Bin 2026-12-18T22:41:00Z mit p = 1,2 %,
  Laufzeit 80 min, Modellversion 2.0.0; zweiter Lauf erkennt den Bin als Duplikat; ein Lauf
  zwei Minuten später ergänzt einen neuen Bin.
- Auswertung auf einem synthetischen Protokoll aus `/tmp/omni/omni_2016.csv` (1.–12. Juni 2016,
  3 389 Vorhersagen): Status `ok`, AUC 0,861, Brier 0,079, Schwelle 0,5: TPR 23,4 %, FPR 2,65 %,
  Präzision 51,8 %, 33 bewertbare Onsets, 12 erkannt (36,4 %), Median-Vorlaufzeit 56,5 min,
  0,168 Fehlalarm-Episoden pro Tag, Abdeckung 99,4 %. Das ist ein Test der Auswertung auf
  historischen OMNI-Daten, keine Live-Validierung.
- Zu wenige Einträge (leeres oder 1-Zeilen-Protokoll) ergeben korrekt `too_few_predictions`.
  Der Downloadpfad für 2026 von CDAWeb lief durch; die aktuelle Vorhersage hatte noch kein
  vollständig abgedecktes Zielfenster und wurde korrekt verworfen.
- Der Workflow selbst lief noch nicht auf GitHub; das YAML wurde nicht mit einem Parser geprüft.
  Die Datei `public/data/validation-live-operational.json` enthält bis zum ersten Lauf den
  Status `pending`.

**Grenzen:** GitHub-Zeitpläne können sich unter Last um Minuten verzögern; verpasste Bins
erscheinen als Lücken in der Abdeckung. Die Erdezeit über die geschätzte Laufzeit ist eine
Näherung; OMNI ist tatsächlich auf die Magnetopause verschoben. Das Protokoll wächst dauerhaft
um etwa 18 MB pro Jahr. Die Aussagekraft wächst erst mit vielen Wochen und verschiedenen
Aktivitätsniveaus.

## Frühere Prüfung: Modell v1.0.0 (Training 2001), Rücktest 2002–2004

Rücktest der Wahrscheinlichkeitsvorhersage aus der Live-Ansicht über drei Jahre außerhalb des
Trainingszeitraums (2002–2004). Gemessen werden Trefferquote, Fehlalarme und Vorlaufzeit gegen
zwei unabhängige Onset-Listen: AL (WDC Kyoto über OMNI) und SML (SuperMAG). Dazu kommen zwei
Abgleiche des Polarlicht-Ovals: live gegen NOAA OVATION und an sieben Tagen (2000–2002) gegen
Satellitengrenzen von IMAGE FUV (eigene Abschnitte unten). Die folgenden Zahlen gelten für das
frühere Modell mit Training nur auf 2001; das aktuelle Modell (Version 3.0.0) wurde auf
2022–2024 geprüft (Abschnitt oben).

**Kurzfassung (Schwelle 0,5, 2002–2004):**

- Trefferquote auf Onset-Ebene: **34,0 %** (AL) bzw. **34,1 %** (SML) der Onsets hatten mindestens
  einen Alarm in den 60 Minuten davor.
- Fehlalarmquote auf 5-Minuten-Schritten: **2,66 %** (AL) bzw. **2,50 %** (SML); Fehlalarmanteil an
  allen Alarm-Schritten 34,3 % (AL) bzw. 31,4 % (SML); 0,31 (AL) bzw. 0,27 (SML) Fehlalarm-Episoden pro Tag.
- Vorlaufzeit: Median **56 min**, Mittel 44,1 min (AL) bzw. 43,1 min (SML); die letzte Warnung vor
  dem Onset lag im Median 4 min zurück.
- Die Rangordnungsgüte ist mit beiden Listen ähnlich: ROC-AUC 0,818 (AL) und 0,803 (SML).
- Mit tieferer Schwelle (0,3) steigt die Trefferquote auf 61,8 % (AL) bzw. 60,5 % (SML), aber die
  Fehlalarmquote auf 8,7 % bzw. 8,4 % und die Fehlalarm-Episoden auf 0,71 bzw. 0,64 pro Tag.
- Ein auf SML-Onsets trainiertes Modell (sonst identisch) hat dieselbe Rangordnungsgüte: AUC 0,818
  gegen AL und 0,803 gegen SML (AL-trainiert: 0,818 bzw. 0,803). Bei fester Schwelle 0,5 warnt es
  häufiger und erkennt 40,3 % der Onsets (AL- und SML-Liste), mit mehr Fehlalarmen (0,35 bzw.
  0,31 Episoden/Tag). Bei gleichem Alarmvolumen sind beide Modelle praktisch gleich (siehe unten).

## Daten und Methode (Modell v1.0.0, Training 2001)

- **Eingabe:** OMNI 5-Minuten-Daten (`OMNI_HRO_5MIN`: By GSM, Bz GSM, Geschwindigkeit, Dichte),
  2001–2004. Die Merkmale sind dieselben 10 Größen wie in `src/lib/probabilistic.ts`
  (4 Stunden Vorgeschichte, 5-Minuten-Raster).
- **Vorhersage:** dieselbe logistische Regression (`src/lib/probabilistic-model.json`) an jedem
  5-Minuten-Schritt. Ziel: Onset innerhalb der nächsten 60 Minuten. Training nur auf 2001
  (AL-Onsets). 2002–2004 sind außerhalb des Trainings; 2002 war bereits das zeitgetrennte
  Prüfjahr, 2003–2004 kommen neu dazu.
- **AL-Onsets:** Newell-&-Gjerloev-(2011)-Kriterien auf 1-Minuten-AL (`OMNI_HRO_1MIN`, WDC Kyoto),
  mit mindestens 30 Minuten Abstand zwischen Onsets (dieselbe Regel wie beim Training).
- **SML-Onsets:** offizielle Onset-Liste von SuperMAG zum Verfahren von Newell & Gjerloev (2011),
  bestimmt aus dem 1-Minuten-SML-Index (Listentyp `newell`). Die SML-Zeitreihe selbst ist nur mit
  SuperMAG-Login abrufbar; deshalb wird die öffentliche, aus SML abgeleitete Onset-Liste verwendet.
- **Schwelle:** 0,5 ist die bereits dokumentierte Schwelle. Die Schwellen 0,2–0,6 werden nur als
  Übersicht gezeigt; keine Schwelle wurde auf den Testjahren optimiert.
- **Kontrolle:** Der Rücktest reproduziert die gespeicherten Testwerte für 2002 exakt
  (AUC 0,8288, Brier 0,1024, TSS 0,1587, Trefferquote 17,79 %, Fehlalarmquote 1,93 % bei Schwelle 0,5).

### Definitionen

- **Alarm:** Wahrscheinlichkeit ≥ Schwelle an einem 5-Minuten-Schritt.
- **Basisrate:** Anteil der 5-Minuten-Schritte, deren Fenster (t, t + 60 min] einen Onset enthält.
- **Trefferquote (TPR):** Anteil der positiven 5-Minuten-Schritte mit Alarm.
- **Fehlalarmquote (FPR):** Anteil der negativen 5-Minuten-Schritte mit Alarm.
- **Präzision:** Anteil der Alarm-Schritte, auf die ein Onset in den nächsten 60 Minuten folgt.
  Der Fehlalarmanteil an Alarmen ist 1 − Präzision.
- **Erkannte Onsets (Ereignis-Ebene):** Ein Onset gilt als erkannt, wenn mindestens ein Alarm-Schritt
  in den 60 Minuten davor liegt. Die Trefferquote auf Ereignis-Ebene ist Anteil erkannter Onsets an
  allen bewertbaren Onsets. Bewertbar sind Onsets ab der zweiten Stunde des Jahres (davor fehlt
  das vollständige 60-Minuten-Fenster).
- **Vorlaufzeit:** Abstand zwischen Onset und der frühesten Warnung im 60-Minuten-Fenster davor.
  Weil der Horizont 60 Minuten beträgt, ist die Vorlaufzeit auf 60 Minuten begrenzt. Zusätzlich ist
  der Abstand zur letzten Warnung vor dem Onset angegeben.
- **Alarm-Episode:** aufeinanderfolgende Alarm-Schritte mit höchstens 30 Minuten Abstand.
  Eine Episode ist eine **Fehlalarm-Episode**, wenn keiner ihrer Alarm-Schritte von einem Onset
  innerhalb von 60 Minuten gefolgt wird.

## Ergebnis 2002–2004 gesamt (Schwelle 0,5)

Bewertet: 315 501 5-Minuten-Schritte (1461 Tage).

| Kennzahl | AL-Onsets | SML-Onsets |
| --- | ---: | ---: |
| Basisrate (Onset in nächsten 60 min) | 21,1 % | 23,5 % |
| ROC-AUC | 0,818 | 0,803 |
| Brier-Score | 0,135 | 0,148 |
| Trefferquote (TPR, 5-Minuten-Schritte) | 18,9 % | 17,8 % |
| Fehlalarmquote (FPR, 5-Minuten-Schritte) | 2,66 % | 2,50 % |
| Präzision (Alarm-Schritte mit Onset) | 65,7 % | 68,6 % |
| Fehlalarmanteil an Alarmen (1 − Präzision) | 34,3 % | 31,4 % |
| TSS (TPR − FPR) | 0,163 | 0,153 |
| Alarmstunden (Summe) | 1 603 h | 1 603 h |
| Bewertbare Onsets | 6 255 | 7 732 |
| Erkannte Onsets | 2 125 (34,0 %) | 2 634 (34,1 %) |
| Verpasste Onsets | 4 130 | 5 098 |
| Vorlaufzeit Median (früheste Warnung) | 56 min | 56 min |
| Vorlaufzeit Mittel | 44,1 min | 43,1 min |
| Vorlaufzeit 25.–75. Perzentil | 31–58 min | 28–58 min |
| Letzte Warnung vor Onset, Median | 4 min | 4 min |
| Alarm-Episoden | 1 350 | 1 350 |
| Fehlalarm-Episoden | 342 (0,31/Tag) | 299 (0,27/Tag) |
| Alarm-Episoden mit Onset | 74,7 % | 77,9 % |

## Ergebnis je Jahr (Schwelle 0,5)

2001 ist das Trainingsjahr und nur als Referenz genannt. 2002–2004 sind außerhalb des Trainings.

**AL-Onsets**

| Jahr | AUC | Basisrate | TPR | FPR | Präzision | erkannte Onsets | Fehlalarm-Episoden/Tag | Vorlaufzeit Median |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2001 (Training) | 0,821 | 13,1 % | 18,7 % | 1,75 % | 61,7 % | 29,1 % (364/1253) | 0,15 | 56 min |
| 2002 | 0,829 | 14,9 % | 17,8 % | 1,93 % | 61,8 % | 30,6 % (441/1443) | 0,23 | 56 min |
| 2003 | 0,775 | 30,7 % | 21,9 % | 5,05 % | 65,8 % | 40,3 % (1232/3057) | 0,47 | 56 min |
| 2004 | 0,822 | 17,8 % | 14,8 % | 1,40 % | 69,7 % | 25,8 % (452/1754) | 0,24 | 56 min |

**SML-Onsets**

| Jahr | AUC | Basisrate | TPR | FPR | Präzision | erkannte Onsets | Fehlalarm-Episoden/Tag | Vorlaufzeit Median |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2001 (Training) | 0,806 | 15,0 % | 17,1 % | 1,64 % | 64,8 % | 28,3 % (443/1568) | 0,13 | 57 min |
| 2002 | 0,788 | 18,3 % | 15,4 % | 1,80 % | 65,8 % | 28,7 % (556/1936) | 0,20 | 56 min |
| 2003 | 0,773 | 32,4 % | 21,6 % | 4,78 % | 68,4 % | 41,7 % (1516/3636) | 0,44 | 54 min |
| 2004 | 0,818 | 19,7 % | 13,9 % | 1,31 % | 72,2 % | 26,0 % (562/2158) | 0,19 | 56 min |

2003 war deutlich aktiver (Basisrate 31–32 %, TPR und FPR höher, AUC niedriger). Die Ergebnisse
sind über die Jahre stabil; die Ereignis-Trefferquote liegt zwischen 26 % und 42 %.

## Schwellenabhängigkeit (2002–2004 gesamt)

| Schwelle | TPR AL | TPR SML | FPR AL | FPR SML | Präzision AL | Präzision SML | erkannte Onsets AL | erkannte Onsets SML | Fehlalarm-Episoden/Tag AL | Fehlalarm-Episoden/Tag SML |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0,2 | 62,8 % | 60,0 % | 18,3 % | 17,8 % | 47,9 % | 50,8 % | 79,7 % | 77,7 % | 0,99 | 0,93 |
| 0,3 | 41,7 % | 39,4 % | 8,72 % | 8,44 % | 56,2 % | 58,8 % | 61,8 % | 60,5 % | 0,71 | 0,64 |
| 0,4 | 28,1 % | 26,5 % | 4,67 % | 4,45 % | 61,7 % | 64,6 % | 46,1 % | 45,7 % | 0,46 | 0,41 |
| 0,5 | 18,9 % | 17,8 % | 2,66 % | 2,50 % | 65,7 % | 68,6 % | 34,0 % | 34,1 % | 0,31 | 0,27 |
| 0,6 | 12,9 % | 12,0 % | 1,48 % | 1,39 % | 70,1 % | 72,5 % | 24,2 % | 24,0 % | 0,21 | 0,20 |

Die Median-Vorlaufzeit beträgt in allen Schwellen 56–57 Minuten; der Unterschied liegt in der Zahl
der erkannten Onsets und Fehlalarme. Die App zeigt die Wahrscheinlichkeit als kontinuierlichen Wert,
nicht als binären Alarm. Bei Schwelle 0,5 bleibt sie in ruhigen Zeiten meist unter der Schwelle.

## Vergleich der Onset-Listen AL und SML

| Jahr | SML-Onsets | AL-Onsets | SML-Onsets mit AL-Onset ±10 min | AL-Onsets mit SML-Onset ±10 min |
| --- | ---: | ---: | ---: | ---: |
| 2001 | 1568 | 1253 | 823 (52,5 %) | 822 (65,6 %) |
| 2002 | 1936 | 1443 | 956 (49,4 %) | 955 (66,2 %) |
| 2003 | 3637 | 3057 | 2007 (55,2 %) | 1999 (65,4 %) |
| 2004 | 2159 | 1755 | 1188 (55,0 %) | 1185 (67,5 %) |

Die SML-Liste enthält rund 24 % mehr Onsets als die AL-Regel. Nur etwa die Hälfte der SML-Onsets
hat einen AL-Onset innerhalb von ±10 Minuten (umgekehrt etwa zwei Drittel). Das ist erwartbar:
verschiedene Indizes und Erkennungsverfahren stimmen oft nur teilweise überein (Lao et al. 2024).
Trotzdem sind AUC, Trefferquote und Fehlalarmquote gegen beide Listen fast gleich. Das Ergebnis
hängt also nicht stark von der Wahl des Index ab.

## SML-trainiertes Modell im Vergleich

Variante: Das Wahrscheinlichkeitsmodell wird auf 2001 mit SML-Onsets als Zielgröße trainiert.
Merkmale, Standardisierung, Lernrate, Regularisierung und Epochenzahl sind gleich wie beim
AL-trainierten Modell (`scripts/compare-sml-al.mjs`). Geprüft werden beide Modelle auf denselben
Jahren 2002–2004, jeweils gegen beide Onset-Listen. Das SML-Modell liegt in
`src/lib/probabilistic-model-sml.json`; die App nutzt weiter das AL-Modell.

**Gewichte (standardisierte Merkmale) und Bias:**

| Merkmal | AL-Modell | SML-Modell |
| --- | ---: | ---: |
| newell_30 | 0,236 | 0,226 |
| newell_60 | −0,097 | −0,006 |
| newell_120 | −0,114 | −0,111 |
| newell_240 | 0,109 | 0,033 |
| bz_south_60 | 0,960 | 0,869 |
| bz_south_180 | −0,154 | −0,109 |
| v_60 | 0,610 | 0,648 |
| logn_60 | 0,303 | 0,299 |
| newell_trend | 0,125 | 0,111 |
| bt_60 | −0,048 | −0,009 |
| Bias | −2,211 | −2,013 |
| Trainings-Basisrate 2001 | 13,1 % | 15,0 % |

Die Gewichte sind ähnlich: starkes Gewicht auf südwärts gerichtetem IMF (60 min), Geschwindigkeit
und Dichte, kleiner Beitrag der 4-Stunden-Reconnectionsrate. Der Bias ist beim SML-Modell höher,
weil SML-Onsets häufiger sind (Basisrate 15,0 % gegenüber 13,1 %).

**Ergebnis 2002–2004 gesamt, Schwelle 0,5:**

| Trainiert auf | Geprüft gegen | AUC | Brier | TPR | FPR | Präzision | TSS | erkannte Onsets | Fehlalarm-Episoden/Tag | Vorlaufzeit Median |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| AL | AL | 0,818 | 0,1345 | 18,9 % | 2,66 % | 65,7 % | 0,163 | 34,0 % (2125/6255) | 0,31 | 56 min |
| AL | SML | 0,803 | 0,1484 | 17,8 % | 2,50 % | 68,6 % | 0,153 | 34,1 % (2634/7732) | 0,27 | 56 min |
| SML | AL | 0,818 | 0,1318 | 24,2 % | 3,78 % | 63,2 % | 0,204 | 40,3 % (2519/6255) | 0,35 | 56 min |
| SML | SML | 0,803 | 0,1441 | 22,9 % | 3,58 % | 66,2 % | 0,193 | 40,3 % (3114/7732) | 0,31 | 56 min |

**Gleiches Alarmvolumen (faire Schwelle):** Bei fester Schwelle 0,5 erzeugt das SML-Modell mehr
Alarm-Schritte (2 130 h gegenüber 1 603 h beim AL-Modell). Wählt man die Schwelle des SML-Modells
so, dass es gleich viele Alarm-Schritte erzeugt wie das AL-Modell bei 0,5 (19 241 Schritte), liegt
sie bei 0,5611. Dann sind die Ergebnisse fast gleich:

| Vergleich bei gleichem Alarmvolumen | AL-Modell (Schwelle 0,5) | SML-Modell (Schwelle 0,5611) |
| --- | ---: | ---: |
| AUC gegen AL / gegen SML | 0,818 / 0,803 | 0,818 / 0,803 |
| erkannte AL-Onsets | 34,0 % (2125/6255) | 33,6 % (2101/6255) |
| erkannte SML-Onsets | 34,1 % (2634/7732) | 33,8 % (2613/7732) |
| Fehlalarm-Episoden/Tag (AL / SML) | 0,31 / 0,27 | 0,30 / 0,25 |
| Vorlaufzeit Median | 56 min | 56 min |

**Ergebnis je Jahr (jedes Modell gegen die eigene Zielgröße):**

| Jahr | AL-Modell → AL: AUC / erkannt / Fehlalarm-Ep./Tag | AL-Modell → SML: AUC / erkannt / Fehlalarm-Ep./Tag | SML-Modell → AL: AUC / erkannt / Fehlalarm-Ep./Tag | SML-Modell → SML: AUC / erkannt / Fehlalarm-Ep./Tag |
| --- | ---: | ---: | ---: | ---: |
| 2001 (Training) | 0,821 / 29,1 % / 0,15 | 0,806 / 28,3 % / 0,13 | 0,819 / 32,6 % / 0,18 | 0,806 / 31,3 % / 0,16 |
| 2002 | 0,829 / 30,6 % / 0,23 | 0,788 / 28,7 % / 0,20 | 0,828 / 35,1 % / 0,29 | 0,787 / 33,4 % / 0,23 |
| 2003 | 0,775 / 40,3 % / 0,47 | 0,773 / 41,7 % / 0,44 | 0,774 / 48,4 % / 0,52 | 0,772 / 49,2 % / 0,49 |
| 2004 | 0,822 / 25,8 % / 0,24 | 0,818 / 26,0 % / 0,19 | 0,822 / 30,5 % / 0,24 | 0,818 / 31,4 % / 0,20 |

**Befund:** Die Wahl der Zielgröße ändert die Rangordnungsgüte nicht (AUC bei beiden Modellen und
beiden Listen gleich, auch in jedem Jahr). Der Unterschied bei Schwelle 0,5 kommt fast nur vom
höheren Bias des SML-Modells: Es warnt öfter und erkennt dadurch mehr Onsets, erzeugt aber auch
mehr Fehlalarme. Bei gleichem Alarmvolumen sind die Modelle praktisch gleich; das SML-Modell hat
einen leicht tieferen Brier-Score (0,1318 gegenüber 0,1345 gegen AL), weil die Basisrate höher ist.
Das AL-trainierte Modell bleibt in der App, weil es bereits dokumentiert und geprüft ist.

## Prüfung des Polarlicht-Ovals gegen NOAA OVATION (Live-Stichprobe)

Einmaliger Abgleich im Live-Betrieb am 18.12.2026 um 07:57 UTC. Geprüft wurde das Oval aus
`getLiveForecast` (`src/lib/live.ts`) gegen die Auroravorhersage des NOAA-SWPC-Modells OVATION
(`https://services.swpc.noaa.gov/json/ovation_aurora_latest.json`). Das Ergebnis ist eine
Stichprobe bei ruhiger Aktivität, keine statistische Validierung.

**Kurzfassung:**

- Bei ruhiger Aktivität (Modell-AL −56,6 nT) sagt OVATION im Norden maximal 24 % Wahrscheinlichkeit
  vorher. Eine fertige Ovallinie enthält das Produkt nicht.
- Bei Schwelle 10 % liegt die äquatorwärtige OVATION-Grenze im Mittel 4,5° weiter äquatorwärts als
  das Modell (mittlere absolute Abweichung 4,5°). Die polwärtige Grenze passt besser (mittlere
  Abweichung −0,9°, mittlere absolute Abweichung 2,9°). OVATION ist im Mittel 3,6° breiter.
- Auf der Tagseite (MLT 6–12) bleibt OVATION unter 10 %. Dort ist bei dieser Schwelle keine Grenze
  definiert.
- Die Abweichung hängt stark von der Schwelle ab. Bei 20 % stimmen die Grenzen in den Nachtstunden
  im Mittel auf etwa 1° überein. Bei 5 % ist die OVATION-Fläche 8,4° breiter und reicht 6,0° weiter
  äquatorwärts.

**Momentaufnahme:**

| Größe | Wert |
| --- | --- |
| App-Abruf | 2026-12-18 07:57:46 UTC |
| Solarwind-Bin (5 min) | 2026-12-18 07:50 UTC |
| Modell-AL | −56,6 nT (\|AL\| 56,6 nT, nicht begrenzt) |
| Laufzeit L1 → Erde | 69 min |
| Oval, Erdezeit | 2026-12-18 08:59 UTC |
| OVATION-Beobachtung | 2026-12-18 07:52 UTC |
| OVATION-Vorhersage | 2026-12-18 09:09 UTC (+77 min) |
| Zeitversatz OVATION − Oval | +10 min |
| OVATION, max. Wahrscheinlichkeit Nord | 24 % |

### Methode

- OVATION liefert die Wahrscheinlichkeit sichtbaren Polarlichts über dem Kopf auf einem
  1°-Raster in geografischen Koordinaten. Eine Ovallinie liefert das Produkt nicht.
- Deshalb wird eine Grenze über eine Wahrscheinlichkeitsschwelle definiert. Für jede MLT-Stunde
  werden alle Rasterzellen im Abstand von ±1 h verwendet. Die äquatorwärtige Grenze ist die
  niedrigste magnetische Breite mit Wahrscheinlichkeit ≥ Schwelle. Die polwärtige Grenze ist die
  höchste. Die Breite ist der Abstand beider Grenzen. Hauptschwelle ist 10 %; zusätzlich werden
  5 % und 20 % gezeigt.
- Das Ovalmodell wird an denselben MLT-Stunden und für seine Erdezeit ausgewertet. Die Abweichung
  ist OVATION minus Modell in Breitengraden. Positive Werte bedeuten: OVATION liegt weiter polwärts
  oder ist breiter.
- Koordinaten: Das OVATION-Raster ist geografisch. Für den Vergleich werden die Zellen in einen
  zentrierten geomagnetischen Dipol umgerechnet (IGRF-14/WMM2025, geomagnetischer Nordpol
  80,85° N, 72,76° W; Sonnenpunkt zur OVATION-Vorhersagezeit). Es gilt
  MLT = 12 + (geomagnetische Länge − geomagnetische Länge des Sonnenpunkts) / 15. Die App nutzt
  korrigierte geomagnetische Breite. Dieser Unterschied ist nicht korrigiert und in den
  Abweichungen enthalten.
- Beide Quellen nutzen Solarwind von L1. Unabhängig sind hier das Modell und das Produkt, nicht die
  Eingabe. Die Zeitpunkte liegen 10 min auseinander; bei ruhigem Solarwind ist der Einfluss klein.

### Ergebnis bei Schwelle 10 %

Grenzen in Grad magnetischer Breite (MLAT). Abweichung = OVATION − Modell.

| MLT | Modell: äquatorwärts–polwärts (Breite) | OVATION: äquatorwärts–polwärts (Breite) | Δ äquatorwärts | Δ polwärts | Δ Breite |
| ---: | --- | --- | ---: | ---: | ---: |
| 00 | 65,8–70,4 (4,5) | 61,4–73,2 (11,8) | −4,4 | +2,8 | +7,3 |
| 06 | 69,5–74,2 (4,7) | kein Signal (max. 8 %) | – | – | – |
| 12 | 74,6–76,6 (2,1) | kein Signal (max. 8 %) | – | – | – |
| 18 | 72,0–74,7 (2,7) | 66,0–67,4 (1,4) | −6,0 | −7,3 | −1,3 |

Bei MLT 18 erreichen nur 11 Rasterzellen 10 %. Die Grenze beschreibt dort einen kleinen Fleck, nicht
das ganze Oval. Bei MLT 06 und 12 liegt das Maximum bei 8 %; deshalb gibt es dort keine Grenze.

### Schwellenabhängigkeit

Mittel über alle MLT-Stunden mit mindestens einer Rasterzelle ≥ Schwelle. Das Modell wird über
dieselben Stunden gemittelt. MAE = mittlere absolute Abweichung.

| Schwelle | MLT-Stunden mit Signal | OVATION: äquatorwärts / polwärts / Breite | Modell: äquatorwärts / polwärts / Breite | Δ äquatorwärts (MAE) | Δ polwärts (MAE) | Δ Breite (MAE) |
| ---: | ---: | --- | --- | ---: | ---: | ---: |
| 5 % | 24/24 | 64,5 / 76,3 / 11,8 | 70,5 / 74,0 / 3,5 | −6,0 (6,0) | +2,3 (3,8) | +8,4 (8,4) |
| 10 % | 12/24 | 63,2 / 71,4 / 8,2 | 67,7 / 72,4 / 4,6 | −4,5 (4,5) | −0,9 (2,9) | +3,6 (4,8) |
| 20 % | 5/24 | 65,0 / 69,7 / 4,7 | 66,1 / 70,9 / 4,8 | −1,1 (1,1) | −1,2 (1,2) | 0,0 (1,0) |

### Befund und Grenzen

- **Kein scharfes Oval in OVATION.** OVATION liefert Wahrscheinlichkeiten. Die Breite der
  OVATION-Fläche ändert sich mit der Schwelle um mehr als einen Faktor 2 (4,7° bei 20 % gegenüber
  11,8° bei 5 %). Eine einzelne „wahre“ Grenze gibt es nicht.
- **Das Modelloval ist schmaler als die niedrige Wahrscheinlichkeitsschwelle.** Bei 20 % stimmen
  die Nachtgrenzen gut überein (mittlere Abweichung um 1°). Bei 5 % ist die OVATION-Fläche 8,4° breiter und reicht
  6,0° weiter äquatorwärts. Das Feldstein-Starkov-Oval beschreibt vor allem das helle Hauptoval;
  OVATION enthält auch diffuses Polarlicht und Protonenpräzipitation.
- **Tagseite schwach.** Bei 10 % fehlt auf der Tagseite jedes Signal. Der Tagesvergleich stützt sich
  deshalb auf 5 % und ist nur eingeschränkt aussagekräftig.
- **Zeit und Eingabe.** OVATION gilt 10 min später als das Oval. Beide Produkte hängen vom selben
  L1-Solarwind ab. Der Vergleich prüft also die unterschiedliche Modellierung, nicht unabhängige
  Eingabedaten.
- **Nur eine Stichprobe.** Die Aktivität war ruhig (|AL| 57 nT, OVATION maximal 24 %). Für belastbare
  Aussagen sind viele Zeitpunkte und Stürme nötig. Der Vergleich mit Satellitengrenzen an sieben
  Tagen (2000–2002) steht im nächsten Abschnitt.
- **Koordinaten näherungsweise.** OVATION wurde in zentrierte Dipolkoordinaten umgerechnet; das
  Modelloval nutzt korrigierte geomagnetische Breite. Dieser Fehler ist in den Zahlen enthalten.

## Prüfung des Polarlicht-Ovals gegen Satellitengrenzen (IMAGE FUV, 7 Stichprobentage 2000–2002 – frühere Stichprobe)

> Der vollständige Datensatz (734 Tage) steht im Abschnitt „Oval gegen IMAGE FUV WIC: alle
> verfügbaren Tage“ oben. Die 7-Tage-Stichprobe bleibt als Vergleich und zur Prüfung der
> Koordinaten-Näherung erhalten.

Abgleich des Modellovals wie in der App gegen Auroralgrenzen aus den WIC-Bildern des IMAGE-Satelliten
(Version 2, Chisham 2022) an 7 Tagen aus den Jahren 2000–2002. Die WIC-Grenzen liegen in AACGM
vor, das Modelloval in CGM; für den Vergleich werden die WIC-Grenzen nach CGM umgerechnet. Die
frühere AACGM-Rechnung steht als Baseline daneben. Weil WIC auch diffuses Polarlicht erfasst, wird
die WIC-Grenze zusätzlich mit der Modellgrenze des diffusen Polarlichts (Feldstein-Starkov, m = 2)
verglichen. Die Stichprobe ist keine Langzeitvalidierung: von 734 Tagen mit gültigen WIC-Grenzen
wurden 7 Tage ausgewählt.

**Kurzfassung:**

- 7 Stichprobentage aus 2000, 2001 und 2002: 3 Sturmtage, 3 ruhige Tage und der GEM-Referenztag
  2000-10-03. Insgesamt 3 167 ausgewertete Satellitenzeitpunkte und 29 904 gültige MLT-Sektoren.
- Koordinaten: Satellit und Modell werden in CGM verglichen (WIC von AACGM nach CGM umgerechnet).
  Die Korrektur ändert die Abweichungen um höchstens 0,2°; die Aussagen bleiben gleich.
- Die Richtung der Abweichung ist über alle 7 Tage stabil. Die äquatorwärtige WIC-Grenze liegt an
  jedem Tag weiter äquatorwärts als die Grenze des Hauptovals (m = 1), mit Tages-Bias zwischen
  −2,4° und −8,2°. Im Mittel sind es −5,3° (MAE 5,6°). Die Stärke hängt von der Aktivität ab:
  bei aktiven Zeiten (AL ≤ −100 nT) sind es −6,9° (MAE 6,9°), bei ruhigen Zeiten −3,2° (MAE 3,7°).
- Die polwärtige Grenze passt an allen Tagen gut: Abweichung im Mittel +0,7°, MAE 3,1°; Tages-Bias
  zwischen −1,5° und +3,2°. Das WIC-Oval ist an allen Tagen breiter (Bias +4,7° bis +7,8°, Mittel
  +6,0°; WIC 11,6° gegenüber Modell 5,6°).
- Gegen die Modellgrenze des diffusen Polarlichts (m = 2) wird die Abweichung an allen 7 Tagen
  kleiner: Bias −1,7° statt −5,3°, MAE 3,0° statt 5,6°, RMSE 3,9° statt 6,4°. Bei ruhigen Zeiten
  passt die diffuse Modellgrenze fast genau (−0,1°, MAE 2,2°); bei aktiven Zeiten bleibt ein Rest
  von −2,9° (MAE 3,5°). An Sturmtagen bleibt der Rest zwischen −1,8° und −4,4°.
- Die vier MLT-Bereiche zeigen fast dieselbe äquatorwärtige Abweichung (−5,2° bis −6,1°). Das ist
  kein reiner Tages- oder Nachtseiten-Effekt.
- WINDMI unterschätzt starke negative AL-Spitzen: bei aktiven Zeiten im Mittel −302 nT Modell
  gegenüber −378 nT beobachtet; am aktivsten Zeitpunkt −867 nT gegenüber −2 863 nT. Bei ruhigen
  Zeiten sagt das Modell etwas mehr Aktivität voraus (−48 nT gegenüber −24 nT).

**Stichprobe und Auswahl:**

Die 7 Tage wurden nach einer festen Regel aus den Tagen mit WIC-Grenzen und OMNI-Daten gewählt:
Je Jahr 2000, 2001 und 2002 der Tag mit dem tiefsten und der Tag mit dem höchsten Tagesminimum von
beobachtetem OMNI-AL, sofern mindestens 1 500 gültige WIC-Sektoren vorliegen. Dazu kommt der
GEM-Referenztag 2000-10-03 (erster Tag des GEM-Sturms). Die Auswahl nutzt beobachtetes AL und die
WIC-Abdeckung, nicht das Modellergebnis. Die Zuordnung zu „Sturmtag“ und „Ruhigem Tag“ folgt dem
Tagesminimum von AL; der GEM-Tag ist ebenfalls ein Sturmtag, wird aber getrennt geführt.

| Tag (UTC) | Rolle | WIC-Zeilen | Ausgewertet | Sektoren | AL beobachtet / Modell (Mittel, nT) |
| --- | --- | ---: | ---: | ---: | ---: |
| 2000-09-30 | Sturmtag | 525 | 456 | 4 915 | −393,9 / −290,4 |
| 2000-10-03 | GEM-Referenztag (Sturm) | 452 | 367 | 3 944 | −306,4 / −226,8 |
| 2000-10-20 | Ruhiger Tag | 511 | 311 | 1 891 | −17,7 / −32,9 |
| 2001-11-12 | Ruhiger Tag | 599 | 522 | 3 498 | −21,4 / −28,5 |
| 2001-11-24 | Sturmtag | 493 | 457 | 4 547 | −360,2 / −389,7 |
| 2002-01-05 | Ruhiger Tag | 584 | 574 | 4 144 | −20,7 / −56,5 |
| 2002-01-10 | Sturmtag | 486 | 480 | 6 965 | −213,0 / −139,6 |

**Umfang der Stichprobe:**

| Größe | Wert |
| --- | --- |
| Satellit | IMAGE FUV WIC, Version 2 (EALB und PALB) |
| Zeitraum | 2000-09-30 bis 2002-01-10 (7 ausgewählte Tage) |
| Satellitengrenzen vorhanden | 3 650 Zeilen mit gültiger beidseitiger Grenze |
| Ausgewertet | 3 167 Zeilen (2000-09-30 00:01:28 bis 2002-01-10 23:58:41 UTC) |
| Ausgeschlossene Zeilen | 483 ohne gültige beidseitige Grenze; 0 ohne 7-h-Vorgeschichte, 0 ohne AL, 0 ohne CGM, 0 ohne Modell |
| Gültige MLT-Sektoren | 29 904 |
| Zeitraster | WIC ca. 2 min; Zuordnung zum letzten OMNI-5-min-Bin davor, Abstand höchstens 5,0 min |
| Modell-AL | WINDMI über die vorherigen 7 h, Start aus dem Nullzustand um 17:00 UTC des Vortags (wie Live-App) |
| Begrenzung des Modell-AL | 137 von 3 167 Zeitpunkten, alle am 2001-11-24 (Gültigkeitsbereich 18–650 nT; Modell-AL wird für das Oval begrenzt) |
| Koordinaten | Satellit: AACGM, umgerechnet nach CGM; Modell: CGM |
| Koordinatenkorrektur | AACGM → CGM mit AACGM-v2 und IGRF-14; Tabelle `public/data/validation-oval-satellite-cgm.json` (3 167 Zeilen, 59 808 Grenzpunkte, 0 fehlend) |
| Solarwind | NASA CDAWeb HAPI, OMNI_HRO_5MIN (By, Bz, v, AL), je Tag ab 17:00 UTC des Vortags; Füllwerte werden als fehlend behandelt, By/Bz/v linear interpoliert |

**Methode:**

- Die IMAGE-FUV-WIC-Grenzen sind die äquatorwärtige (EALB) und die polwärtige (PALB)
  Auroraluminiszenzgrenze. Sie wurden für 1-h-MLT-Bins (00–01 bis 23–24 MLT) aus der
  Intensitätsverteilung der WIC-Bilder bestimmt (Gaussian-FWHM-Verfahren; Longden et al. 2010;
  Datensatz Chisham 2022). Der Wert 0 bedeutet: keine Grenze bestimmbar. Die Daten liegen in AACGM
  (Altitude Adjusted Corrected Geomagnetic) vor.
- Koordinaten: Die WIC-Grenzen werden von AACGM nach CGM umgerechnet. Dazu wird die AACGM-MLT
  in AACGM-Länge umgerechnet (AACGM-v2), dann AACGM-Breite/-Länge bei 110 km in geografische
  Koordinaten. Die IGRF-14-Feldlinie wird zum Dipoläquator verfolgt und entlang einer Dipol-Feldlinie
  auf 110 km zurückgeführt; das ergibt die CGM-Breite. Die CGM-MLT folgt aus dem Großkreis durch
  Punkt und CGM-Pol (Definition des NASA-OMNIWeb-CGM-Dienstes). Die Tabelle liegt in
  `public/data/validation-oval-satellite-cgm.json` (kompaktes JSON); erzeugt wird sie mit
  `scripts/convert-oval-satellite-coords.mjs`.
- Das Modelloval wird wie in der Live-App berechnet: WINDMI mit nominellen Parametern
  (λ_AL = 3275 A/nT) über die vorherigen 7 h der 5-Minuten-OMNI-Daten (By, Bz, v), danach das
  Feldstein-Starkov-Oval aus dem WINDMI-AL am Satellitenzeitpunkt. Für jeden Stichprobentag startet
  WINDMI um 17:00 UTC des Vortags aus dem Nullzustand; damit wird der ganze Tag ab 00:00 UTC
  ausgewertet. Alle Zeilen haben eine vollständige 7-h-Vorgeschichte.
- Zusätzlich wird die WIC-Grenze mit der Grenze des diffusen Polarlichts aus demselben
  Feldstein-Starkov-Oval verglichen (m = 2, mit demselben |AL|). Für |AL| = 18–650 nT liegt diese
  Grenze im Mittel etwa 4,3° äquatorwärts der Hauptoval-Grenze (m = 1). Die Modellbreite bis zur
  diffusen Grenze ist im Mittel 9,2° gegenüber 5,6° bis zur Hauptoval-Grenze.
- Jeder Satellitenzeitpunkt wird dem letzten OMNI-5-min-Bin davor zugeordnet. Das Modelloval wird
  linear zwischen den 0,25-h-MLT-Stützstellen interpoliert. Die äquatorwärtige und die diffuse
  Modellgrenze werden am CGM-MLT der äquatorwärtigen WIC-Grenze ausgewertet, die polwärtige
  Modellgrenze am CGM-MLT der polwärtigen WIC-Grenze; die Modellbreite am mittleren CGM-MLT beider
  Grenzen. Verglichen werden nur Bins, in denen beide Satellitengrenzen > 0 sind und die polwärtige
  über der äquatorwärtigen liegt.
- AACGM-Baseline: Dieselbe Stichprobe wird zusätzlich in AACGM gerechnet. Das Modell wird dabei am
  AACGM-MLT-Bin-Mittelpunkt (00:30, 01:30, …, 23:30 MLT) mit dem 0,25-h-Raster ausgewertet. Die
  Differenz CGM minus AACGM zeigt den Effekt der Koordinatenkorrektur.
- Abweichung = Satellit − Modell in Grad magnetischer Breite (MLAT). Positiv heißt: Satellit liegt
  weiter polwärts oder ist breiter. MAE = mittlere absolute Abweichung, RMSE = Wurzel der mittleren
  quadratischen Abweichung.
- Aktiv/Ruhig: beobachtetes OMNI-AL am zugeordneten 5-min-Zeitpunkt ≤ −100 nT bzw. > −100 nT.
  Damit wird auch geprüft, wie gut der WINDMI-AL selbst an diesen Zeiten passt.
- AACGM und CGM sind beide korrigierte geomagnetische Systeme, aber nicht identisch. Die
  Umrechnung nutzt den Dipolpol 79,5683° N, −71,5700° O (IGRF-14) und den CGM-Pol für 2000 bei
  110 km: 81,68° N, 277,66° O (NASA OMNIWeb). Die verbleibende Unsicherheit der Umrechnung ist
  klein (weniger als etwa 0,1° gegen den NASA-Dienst). Die Tabelle speichert Breite und MLT
  gerundet auf 0,01° bzw. 0,01 h.

**Ergebnis gesamt (29 904 MLT-Sektoren, CGM):**

Mittelwerte in Grad MLAT; Abweichung = Satellit − Modell.

| Größe | Satellit | Modell | Abweichung (Bias) | MAE | RMSE | Median | Spanne |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Äquatorwärtige Grenze (Modell m = 1) | 62,1 | 67,4 | −5,3 | 5,6 | 6,4 | −5,1 | −22,9 bis +11,7 |
| Polwärtige Grenze | 73,7 | 73,0 | +0,7 | 3,1 | 3,8 | +0,9 | −11,3 bis +13,2 |
| Breite (Modell m = 1) | 11,6 | 5,6 | +6,0 | 6,2 | 7,3 | +5,6 | −5,9 bis +30,7 |
| Äquatorwärtige Grenze gegen Modell diffus (m = 2) | 62,1 | 63,8 | −1,7 | 3,0 | 3,9 | −1,6 | −20,5 bis +15,2 |
| Breite bis Modell diffus (m = 2) | 11,6 | 9,2 | +2,4 | 3,8 | 5,0 | +2,0 | −10,6 bis +28,4 |

Vergleich der äquatorwärtigen WIC-Grenze mit beiden Modellgrenzen (CGM):

| Modellgrenze | Modell-Lage | Abweichung (Bias) | MAE | RMSE | Median | Verringerung gegenüber m = 1 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Hauptoval (m = 1) | 67,4 | −5,3 | 5,6 | 6,4 | −5,1 | — |
| Diffuses Polarlicht (m = 2) | 63,8 | −1,7 | 3,0 | 3,9 | −1,6 | Bias 3,6° kleiner, MAE 2,6° kleiner |

**Ergebnis je Tag (CGM):**

Abweichungen in Grad MLAT als Bias (MAE). Δ = Satellit − Modell.

| Tag | Rolle | Ausgewertet / Sektoren | Satellit: äq / pol / Breite | Modell: äq / pol / Breite | Δ äq (MAE) | Δ pol (MAE) | Δ Breite (MAE) | Δ äq gegen diffus m = 2 (MAE) |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| 2000-09-30 | Sturmtag | 456 / 4 915 | 59,6 / 71,7 / 12,1 | 65,8 / 73,2 / 7,4 | −6,1 (6,2) | −1,5 (2,6) | +4,7 (5,0) | −2,0 (2,5) |
| 2000-10-03 | GEM-Referenztag | 367 / 3 944 | 58,2 / 72,8 / 14,6 | 66,4 / 73,2 / 6,8 | −8,2 (8,2) | −0,3 (2,7) | +7,8 (7,9) | −4,4 (4,7) |
| 2000-10-20 | Ruhig | 311 / 1 891 | 65,7 / 74,8 / 9,0 | 69,3 / 72,9 / 3,6 | −3,6 (3,8) | +1,9 (2,6) | +5,4 (5,5) | −0,4 (1,9) |
| 2001-11-12 | Ruhig | 522 / 3 498 | 66,8 / 76,0 / 9,2 | 69,8 / 72,8 / 3,1 | −2,9 (3,5) | +3,2 (3,5) | +6,1 (6,1) | +0,1 (2,3) |
| 2001-11-24 | Sturmtag | 457 / 4 547 | 58,9 / 71,7 / 12,7 | 66,2 / 72,8 / 6,6 | −7,3 (7,6) | −1,1 (3,9) | +6,2 (6,2) | −2,9 (4,3) |
| 2002-01-05 | Ruhig | 574 / 4 144 | 65,7 / 75,0 / 9,3 | 68,1 / 72,7 / 4,5 | −2,4 (3,1) | +2,3 (3,0) | +4,7 (4,8) | +0,5 (1,8) |
| 2002-01-10 | Sturmtag | 480 / 6 965 | 62,5 / 74,7 / 12,2 | 67,8 / 73,3 / 5,5 | −5,3 (5,4) | +1,4 (3,1) | +6,8 (6,9) | −1,8 (2,7) |

Die äquatorwärtige Abweichung ist an allen 7 Tagen negativ, die Breitenabweichung an allen 7 Tagen
positiv. Die drei Sturmtage liegen bei der äquatorwärtigen Abweichung zusammen mit dem GEM-Tag
zwischen −5,3° und −8,2°, die drei ruhigen Tage zwischen −2,4° und −3,6°. Gegen die diffuse
Modellgrenze sinkt der Bias an jedem Tag (Verringerung 1,9° bis 4,4°); an den ruhigen Tagen bleibt
fast kein Bias, an den Sturmtagen 1,8° bis 4,4°.

**Effekt der Koordinatenkorrektur (CGM gegenüber AACGM):**

Dieselbe Stichprobe, einmal in AACGM (bisherige Rechnung) und einmal in CGM. Änderung = CGM − AACGM.

| Größe | AACGM Bias | CGM Bias | Änderung Bias | AACGM MAE | CGM MAE | Änderung MAE |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Äquatorwärtige Grenze (m = 1) | −5,1 | −5,3 | −0,2 | 5,4 | 5,6 | +0,2 |
| Polwärtige Grenze | +0,8 | +0,7 | −0,1 | 3,1 | 3,1 | 0,0 |
| Breite (m = 1) | +5,9 | +6,0 | +0,1 | 6,0 | 6,2 | +0,2 |
| Äquatorwärtige Grenze gegen diffus (m = 2) | −1,5 | −1,7 | −0,2 | 2,8 | 3,0 | +0,2 |
| Breite bis diffus (m = 2) | +2,3 | +2,4 | +0,1 | 3,7 | 3,8 | +0,1 |

Die mittlere WIC-Lage ändert sich von 62,3° auf 62,1° (äquatorwärtig), von 73,8° auf 73,7°
(polwärtig) und die Breite von 11,5° auf 11,6°. Die mittlere Modellage ändert sich kaum
(äquatorwärtig 67,4°, polwärtig 73,0°, Breite 5,6°; diffus 63,8°). Die Korrektur ist also klein:
Alle Abweichungen ändern sich um höchstens 0,2°. Die früheren Aussagen bleiben gültig.

**Ergebnis nach MLT-Bereich (CGM):**

| MLT-Bereich | Sektoren | Satellit: äq / pol / Breite | Modell: äq / pol / Breite | Δ äq (MAE) | Δ pol (MAE) | Δ Breite (MAE) | Δ äq gegen diffus m = 2 (MAE) |
| --- | ---: | --- | --- | ---: | ---: | ---: | ---: |
| 00–06 (Nacht) | 11 599 | 60,5 / 72,5 / 12,0 | 65,7 / 72,9 / 7,2 | −5,3 (5,4) | −0,4 (2,9) | +4,8 (5,1) | −1,9 (2,5) |
| 06–12 (Morgen) | 3 585 | 63,4 / 74,5 / 11,1 | 69,5 / 73,7 / 4,2 | −6,1 (6,2) | +0,8 (2,9) | +6,9 (6,9) | +0,2 (2,6) |
| 12–18 (Tag) | 4 294 | 66,4 / 76,3 / 9,9 | 71,7 / 74,4 / 2,7 | −5,3 (5,4) | +1,9 (3,0) | +7,2 (7,2) | −1,3 (3,2) |
| 18–24 (Abend) | 10 426 | 61,6 / 73,7 / 12,1 | 66,8 / 72,3 / 5,5 | −5,2 (5,6) | +1,4 (3,3) | +6,6 (6,6) | −2,4 (3,5) |

Die Zahl der Sektoren ist ungleich: Der Morgen hat weniger gültige Grenzen als die Nacht oder der
Abend. Die äquatorwärtige Abweichung ist in allen vier MLT-Bereichen fast gleich groß (−5,2° bis
−6,1°). Gegen die Modellgrenze des diffusen Polarlichts (m = 2) ist der Bias am Morgen fast null
(+0,2°), am Abend bleibt er am größten (−2,4°).

**Ergebnis nach Aktivität (CGM):**

| Klasse | Zeiten | AL beobachtet | AL Modell | Sektoren | Satellit: äq / pol / Breite | Modell: äq / pol / Breite | Δ äq (MAE) | Δ pol (MAE) | Δ Breite (MAE) | Δ äq gegen diffus m = 2 (MAE) |
| --- | ---: | ---: | ---: | ---: | --- | --- | ---: | ---: | ---: | ---: |
| Aktiv (AL ≤ −100 nT) | 1 442 | −378,3 | −301,7 | 17 394 | 59,6 / 72,6 / 13,0 | 66,4 / 73,1 / 6,7 | −6,9 (6,9) | −0,5 (3,0) | +6,4 (6,6) | −2,9 (3,5) |
| Ruhig (AL > −100 nT) | 1 725 | −24,3 | −48,3 | 12 510 | 65,5 / 75,2 / 9,7 | 68,8 / 72,9 / 4,1 | −3,2 (3,7) | +2,3 (3,2) | +5,6 (5,6) | −0,1 (2,2) |

Die Verringerung durch die diffuse Modellgrenze gilt für beide Aktivitätsklassen: Bei aktiven
Zeiten sinkt der Bias von −6,9° auf −2,9° (MAE 6,9° auf 3,5°), bei ruhigen von −3,2° auf −0,1°
(MAE 3,7° auf 2,2°). Bei ruhigen Zeiten passt die diffuse Grenze fast genau; bei aktiven Zeiten
bleibt ein Rest von etwa 3°.

**Beispiele (Mittel über die gültigen Sektoren des Zeitpunkts, CGM):**

| Zeit UTC | AL beobachtet / Modell | Sektoren | Satellit: äq / pol / Breite | Modell: äq / pol / Breite | Δ äq (m = 1) | Δ äq gegen diffus (m = 2) | Δ pol | Δ Breite |
| --- | --- | ---: | --- | --- | ---: | ---: | ---: | ---: |
| 2001-11-24 13:51:28 | −2 863,0 / −866,5 | 9 | 53,0 / 68,7 / 15,7 | 61,6 / 72,6 / 11,0 | −8,6 | −1,7 | −3,9 | +4,7 |
| 2002-01-10 07:13:31 | +7,0 / −42,3 | 15 | 65,8 / 76,0 / 10,2 | 69,3 / 73,1 / 3,8 | −3,5 | −0,6 | +2,8 | +6,4 |

Die Beispiele zeigen die Extreme der Stichprobe (stärkstes beobachtetes AL und ruhigstes
beobachtetes AL). Der aktive Fall hat nur 9 gültige Sektoren, der ruhige Fall 15.

**Befund und Grenzen:**

- **Richtung stabil, Stärke aktivitätsabhängig.** Die äquatorwärtige WIC-Grenze liegt an allen
  7 Tagen weiter äquatorwärts als das Hauptoval (m = 1), und das WIC-Oval ist an allen Tagen
  breiter. Die Stärke schwankt aber deutlich: −2,4° bis −8,2° an der äquatorwärtigen Grenze.
  Die frühere Einzelmessung am GEM-Tag (−8,7° im alten Lauf mit Vorgeschichte ab 00:00 UTC) lag am
  starken Ende; über alle 7 Tage und beide Aktivitätsklassen sind es −5,3° (aktiv −6,9°, ruhig
  −3,2°). Die polwärtige Grenze bleibt dagegen mit MAE 3,1° stabil.
- **Diffuses Polarlicht erklärt den größten Teil der äquatorwärtigen Abweichung.** Gegen die
  Modellgrenze des diffusen Polarlichts (m = 2) sinkt der Bias an allen 7 Tagen, im Mittel von
  −5,3° auf −1,7° (MAE 5,6° auf 3,0°). Bei ruhigen Zeiten verschwindet die Abweichung fast
  (−0,1°); bei aktiven Zeiten bleibt ein Rest von −2,9° (MAE 3,5°), an Sturmtagen von 1,8° bis
  4,4°. WIC ist eine Luminiszenzgrenze und keine Präzipitationsgrenze; die verbleibende Abweichung
  misst Modell plus Definitionsunterschied.
- **MLT-Bereiche ähnlich.** Die äquatorwärtige Abweichung liegt in allen vier MLT-Bereichen
  zwischen −5,2° und −6,1°. Die diffuse Modellgrenze passt am Morgen am besten (+0,2°), am Abend
  bleibt der größte Rest (−2,4°). Die Fallzahlen sind ungleich (3 585 bis 11 599 Sektoren).
- **WINDMI-AL.** Bei aktiven Zeiten unterschätzt WINDMI die negative AL-Spitze im Mittel
  (−302 nT gegenüber −378 nT); bei ruhigen Zeiten ist es zu negativ (−48 nT gegenüber −24 nT).
  Das Oval folgt dem Modell-AL, nicht dem beobachteten AL. Der mittlere Fehler Modell minus
  beobachtet ist +22 nT, MAE 136 nT, RMSE 324 nT. Am aktivsten Zeitpunkt steht −867 nT Modell
  gegen −2 863 nT beobachtet. Am 2001-11-24 liegt der Modell-AL an 137 von 457 Zeitpunkten
  außerhalb des Gültigkeitsbereichs von 18–650 nT; das Oval wird dort mit dem Grenzwert 650 nT
  berechnet.
- **Keine Zufallsstichprobe, keine Langzeitvalidierung.** 7 der 734 Tage mit gültigen
  WIC-Grenzen wurden nach Tagesminimum von AL und WIC-Abdeckung ausgewählt (mindestens 1 500
  Sektoren). Die Auswahl bevorzugt Tage mit guter Abdeckung und Extreme der Aktivität; sie ist
  nicht repräsentativ für alle Wetterlagen. Es fehlen Sommer (WIC-Abdeckung in den gewählten
  Monaten September, Oktober, November, Januar), weitere Jahre, die Südhalbkugel und die Zeit nach
  Oktober 2002. Eine Aussage über die Häufigkeit oder Größe von Fehlern im Dauerbetrieb ist das
  nicht.
- **Ungleiche Abdeckung.** Die WIC-Auswertung liefert nicht zu jedem Zeitpunkt und nicht in jedem
  MLT-Bin eine Grenze. 483 der 3 650 Satellitenzeilen haben keine gültige beidseitige Grenze.
  Zwischen den Tagen schwanken die Sektoren von 1 891 (2000-10-20) bis 6 965 (2002-01-10).
- **Zeit, Eingabe und Füllwerte.** Der Zeitversatz zwischen WIC-Zeitpunkt und OMNI-Bin beträgt
  höchstens 5,0 min (5-Minuten-Raster). Die WIC-Grenzen sind auf 1-h-MLT-Bins und ca.
  2-min-Zeitauflösung begrenzt. OMNI-Füllwerte (9999.99 für IMF, 99999.9 für Geschwindigkeit)
  werden als fehlend behandelt; By, Bz und v werden linear interpoliert. An den ausgewerteten
  Zeitpunkten fehlt kein beobachtetes AL. WINDMI startet an jedem Tag um 17:00 UTC des Vortags aus
  dem Nullzustand; ein Einschwingfehler zu Tagesbeginn ist in den ersten Stunden nicht
  auszuschließen.
- **Koordinatenfehler klein.** Die WIC-Grenzen sind von AACGM nach CGM umgerechnet; die Korrektur
  ändert die Abweichungen um höchstens 0,2°. Die verbleibende Unsicherheit der Umrechnung gegen
  den NASA-OMNIWeb-Dienst ist kleiner als etwa 0,1°.
- **Keine Live-Grenzen.** IMAGE war von 2000 bis 2002 aktiv. Der Vergleich ist daher historisch und
  nicht wie OVATION live. Eine öffentliche, operationelle Grenze in MLT aus aktuellen
  Satellitenbildern stand nicht zur Verfügung.

## Einordnung und Grenzen

- **Vorlaufzeit ist auf 60 Minuten begrenzt.** Der Median von 56 Minuten bedeutet, dass die
  Wahrscheinlichkeit bei erkannten Onsets meist schon am Beginn des 60-Minuten-Fensters über der
  Schwelle lag. Die letzte Warnung lag im Median 4 Minuten vor dem Onset. Eine Aussage über
  Vorlaufzeiten länger als 60 Minuten ist mit diesem Modell nicht möglich.
- **OMNI ist auf die Magnetopause zeitverschoben.** Der Rücktest misst die Modellgüte bei
  zeitlich ausgerichteter Eingabe. Die Live-App nutzt L1-Daten; die Laufzeit zur Erde steht dort
  als eigener Wert (ca. 30–60 Minuten). Diese Laufzeit ist in den Zahlen oben nicht enthalten.
- **Wahrscheinlichkeitsmodell, nicht WINDMI.** Geprüft wurde die probabilistische Vorhersage
  (die Karte „Substurm-Onset in den nächsten 60 min“). Der WINDMI-Modell-AL ist ein Nowcast und
  nicht Teil dieser Trefferquoten; seine GEM-Reproduktion ist separat dokumentiert (README).
- **Training nur 2001 (Modell v1.0.0).** Diese Einschränkung gilt für das frühere Modell. Das
  aktuelle Modell (v3.0.0) ist auf 2001–2019 trainiert und auf 2022–2024 geprüft; auch dort
  schwankt die Güte mit der Aktivität und den Einzeljahren (siehe oben).
- **Schwellen nicht optimiert.** 0,5 war bereits die dokumentierte Schwelle. Die Tabellen zeigen
  den Kompromiss: tiefere Schwellen erkennen mehr Onsets, erzeugen aber deutlich mehr Fehlalarme.
- **Onsets sind Definitionssache.** Die AL-Onsets stammen aus 1-Minuten-AL (WDC Kyoto über OMNI);
  die SML-Onsets aus der offiziellen SuperMAG-Liste (Newell & Gjerloev 2011). Beide Listen sind
  Näherungen; SuperMAG weist auf mögliche Datenfehler hin („not final data“).
- **Kein operationeller Warndienst.** Die Zahlen belegen eine begrenzte, aber messbare
  Vorhersagefähigkeit. Sie sind keine Zusage für einzelne Substürme.

## Reproduktion

Der Rücktest liegt in `scripts/validate-live.mjs` und schreibt `public/data/validation-live.json`.
Benötigt werden in `/tmp/omni`:

- `omni_2001.csv` … `omni_2004.csv` (OMNI_HRO_5MIN, Spalten By, Bz, v, Vx, n, T, AL)
- `al1m_2001.csv` … `al1m_2004.csv` (OMNI_HRO_1MIN, AL_INDEX)
- `sml_newell_2001.txt` … `sml_newell_2004.txt` (SuperMAG-Onset-Liste, `list=newell`)

```bash
node scripts/validate-live.mjs /tmp/omni
```

Der Modellvergleich (AL- vs. SML-Training) liegt in `scripts/compare-sml-al.mjs` und schreibt
`public/data/validation-sml-model.json` sowie `src/lib/probabilistic-model-sml.json`:

```bash
node scripts/compare-sml-al.mjs /tmp/omni
```

Die Kontrolle im Skript bestätigt die gespeicherten Trainingswerte des AL-Modells für 2001
(AUC 0,8208, Brier 0,0920, TPR 18,69 %, FPR 1,75 %) und reproduziert die Rücktestwerte für 2002
exakt.

Die Download-Befehle stehen in der README. Datenquellen: NASA CDAWeb HAPI (OMNI; AL-Index von
WDC Kyoto) und SuperMAG (Gjerloev 2012; Newell & Gjerloev 2011).

Der Oval-Abgleich liegt in `scripts/check-oval-ovation.mjs`. Das Skript berechnet die
Live-Vorhersage direkt mit `getLiveForecast` (`src/lib/live.ts`), holt die aktuelle
OVATION-Datei, vergleicht sie und schreibt `public/data/validation-oval-live.json`:

```bash
node --experimental-strip-types scripts/check-oval-ovation.mjs
```

Die gespeicherte Datei ist die Momentaufnahme vom 18.12.2026, 07:57 UTC. Ein neuer Lauf ersetzt sie
durch eine neue Live-Stichprobe. OVATION-Daten: NOAA SWPC, OVATION Prime (Newell et al. 2009;
Machol et al. 2012).

Der Satelliten-Abgleich liegt in `scripts/check-oval-satellite.mts`. Die 7 Stichprobentage stehen
in `scripts/lib/oval-satellite-data.mjs`. Das Skript lädt die IMAGE-WIC-Grenzen (EALB/PALB,
Version 2, zusammen etwa 120 MB) und die OMNI-5-min-Daten (NASA CDAWeb HAPI) je Tag ab 17:00 UTC
des Vortags einmalig in den Cache (`SAT_CACHE`, Standard `/tmp/oval-satellite`) und schreibt
`public/data/validation-oval-satellite.json`. Für die CGM-Koordinaten liest es die Tabelle
`public/data/validation-oval-satellite-cgm.json`:

```bash
node --experimental-strip-types scripts/check-oval-satellite.mts
```

Die CGM-Tabelle wird mit `scripts/convert-oval-satellite-coords.mjs` erzeugt. Beide Skripte
nutzen dieselben Stichproben-, Download- und Parse-Helfer in `scripts/lib/oval-satellite-data.mjs`.
Das Konvertierungsskript lädt die AACGM-v2-C-Bibliothek und die IGRF-14-Koeffizienten nach
`/tmp/oval-satellite-cgm`, baut den kleinen Konverter `scripts/aacgm_to_cgm.c` mit `gcc` und
rechnet die WIC-Grenzen der 7 Tage (59 808 Grenzpunkte) von AACGM nach CGM um:

```bash
node scripts/convert-oval-satellite-coords.mjs
```

Satellitendaten: Chisham, G. (2022), NERC EDS UK Polar Data Centre,
doi:10.5285/fa592594-93e0-4ee1-8268-b031ce21c3ca. Die Dateien sind feste Archivdaten; ein neuer
Lauf liefert dieselben Zahlen. Der Vergleich mit der Modellgrenze des diffusen Polarlichts (m = 2)
steht im selben Skript und in derselben Ausgabedatei. Die AACGM-Baseline und die CGM-Ergebnisse
stehen nebeneinander in `coordinateComparison`.

## Phase 1: SuperMAG-Magnetometer im Wahrscheinlichkeitsmodell (2001 Training, 2002–2004 Test)

Offline-Vergleich des heutigen Solarwind-Modells (A) mit drei Erweiterungen um SuperMAG-Daten.
Training ist wie bisher nur 2001 (OMNI 5-min, AL-Onsets). Geprüft wird auf 2002–2004 außerhalb
des Trainings gegen AL-Onsets und die SuperMAG-Onset-Liste (Newell & Gjerloev 2011).

**Kurzfassung:**

- Die Pipeline reproduziert die Baseline exakt: Gewichte max. Abweichung 0, Bias 0,000003; auf
  allen 315 501 Testschritten ergeben sich dieselben Werte wie bisher (AUC 0,8182/0,8033,
  Trefferquote 33,97 %/34,07 %).
- Bei fester Schwelle 0,5 steigt die Trefferquote mit Magnetometerdaten von 34,0 % auf 38,3–38,4 %
  (AL) bzw. von 34,1 % auf 37,5–38,0 % (SML). Gleichzeitig steigen aber Alarmvolumen und
  Fehlalarm-Episoden. Das ist kein sauberer Gewinn.
- Bei **gleichem Alarmvolumen** bleibt die Trefferquote praktisch gleich (AL 34,0 % gegenüber
  33,5–34,0 %, SML 34,1 % gegenüber 33,1–33,7 %). Die Fehlalarm-Episoden pro Tag sinken leicht
  (AL 0,313 gegenüber 0,273–0,282, SML 0,274 gegenüber 0,249–0,256). AUC und Brier-Score werden
  etwas besser.
- **Befund:** Der Gewinn ist klein. Die Varianten C (MLT-Sektoren) und D (+WINDMI) sind am besten,
  aber der Unterschied zu A ist gering. Die Phase-1-Abbruchregel (kein klarer Gewinn) ist damit
  nicht erfüllt; das Live-Modell bleibt unverändert. Vor einem Einbau sind mehr Trainingsjahre und
  eine echte Kalibrierung nötig (Phase 2).

**Daten und Methode:**

- SuperMAG 1-min: SML, SMU, SME, SMLmlt, SMUmlt, Stationsanzahl sowie SMLr/SMLrmlt und
  SMUr/SMUrmlt (24 MLT-Sektoren mit je 3 h MLT-Fenster, Newell & Gjerloev 2014).
- Aggregation auf 5 min: Der Wert bei Zeitpunkt T nutzt die 1-min-Werte in (T − 5 min, T], ist
  also kausal. Fehlende 5-min-Bins bleiben fehlend; rollende Mittel brauchen mindestens 60 %
  gültige Werte.
- SuperMAG-Daten wurden nur lokal nach `/tmp/omni` geladen und nicht ins Repository übernommen
  (SuperMAG Rules of the Road). Auch die trainierten Gewichte liegen nur lokal
  (`/tmp/omni/supermag-models.json`); die öffentliche JSON enthält nur aggregierte Kennzahlen.
- WINDMI mit nominellen Parametern wie in der Live-App, durchgehend 2001–2004 aus dem Nullzustand.
  Die ersten 12 h 2001 gelten als Aufwärmphase.
- Gemeinsames Testset: alle Varianten werden auf denselben 314 306 von 315 501 Testschritten
  ausgewertet, auf denen alle 24 Merkmale (Solarwind, SuperMAG, WINDMI) endlich sind (99,6 %).
- Merkmale:
  - A (10): die bisherigen Solarwind-Merkmale.
  - B (+7): SML aktuell, SML-Mittel 30/60/180 min, SMU- und SME-Mittel 60 min, SML-Änderung
    (Mittel der letzten 15 min minus Mittel der 15 min davor).
  - C (+5): SML-Mittel 60 min in Nacht-, Abend-, Morgen- und Tagsektor sowie Nacht minus Tag.
  - D (+2): WINDMI-Modell-AL und SML minus WINDMI-AL.
- Training: logistische Regression mit denselben Einstellungen wie bei A (L2 0,001, Lernrate 0,5,
  1500 Epochen), Standardisierung nur aus dem Training. Keine Abstimmung auf 2002–2004.
- `Treffer ≥ 15 min`: Anteil der Onsets mit mindestens einem Alarm 15–60 min vor dem Onset.
  Alarme unter 15 min Vorlauf zählen hier nicht, damit ein Nowcast nicht als Vorhersage zählt.
- Gleiches Alarmvolumen: Schwelle je Variante so gewählt, dass sie auf dem Testset gleich viele
  Alarm-Schritte erzeugt wie A bei 0,5. Die Schwelle ist auf Testdaten gewählt und dient nur dem
  relativen Vergleich.

**Datenumfang:**

| Jahr | OMNI-5-min-Zeilen | SuperMAG-5-min-Zeilen | AL-Onsets | SML-Onsets | Basissamples |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2001 | 105 119 | 105 095 | 1 253 | 1 568 | 105 071 |
| 2002 | 105 119 | 104 405 | 1 443 | 1 936 | 105 071 |
| 2003 | 105 119 | 104 890 | 3 057 | 3 637 | 105 071 |
| 2004 | 105 407 | 105 359 | 1 755 | 2 159 | 105 359 |

Trainingsumfang: A 105 071, B/C 105 046, D 104 950 Samples. Testset gesamt 315 501, gemeinsames
Testset 314 306 Samples (AL 6 255, SML 7 732 auswertbare Onsets).

**Ergebnis bei Schwelle 0,5 (gemeinsames Testset):**

| Variante | AUC AL | Brier AL | Treffer AL | Treffer ≥ 15 min AL | Fehlalarm-Ep./Tag AL | AUC SML | Brier SML | Treffer SML | Treffer ≥ 15 min SML | Fehlalarm-Ep./Tag SML |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A Solarwind | 0,8177 | 0,1348 | 33,97 % | 30,01 % | 0,313 | 0,8029 | 0,1487 | 34,07 % | 29,53 % | 0,274 |
| B + SML/SMU/SME | 0,8206 | 0,1327 | 38,43 % | 34,56 % | 0,340 | 0,8045 | 0,1469 | 38,04 % | 33,72 % | 0,318 |
| C + MLT-Sektoren | 0,8219 | 0,1328 | 37,95 % | 34,13 % | 0,329 | 0,8045 | 0,1476 | 37,48 % | 33,10 % | 0,299 |
| D + WINDMI | 0,8221 | 0,1326 | 38,27 % | 34,60 % | 0,338 | 0,8048 | 0,1473 | 37,74 % | 33,39 % | 0,309 |

Die höhere Trefferquote bei 0,5 kommt vor allem von mehr Alarmen: TPR/FPR AL 18,93 %/2,66 %
(A) gegenüber 22,25–22,93 %/2,98–3,21 % (B–D); SML 17,83 %/2,51 % gegenüber 20,64–21,47 %/
2,89–3,06 %. Median-Vorlaufzeit bleibt in allen Varianten 56 min.

**Ergebnis bei gleichem Alarmvolumen (314 306 Alarm-Schritte wie A bei 0,5):**

| Variante | Schwelle | AUC AL | Brier AL | Treffer AL | Treffer ≥ 15 min AL | Fehlalarm-Ep./Tag AL | AUC SML | Brier SML | Treffer SML | Treffer ≥ 15 min SML | Fehlalarm-Ep./Tag SML |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A Solarwind | 0,5000 | 0,8177 | 0,1348 | 33,97 % | 30,01 % | 0,313 | 0,8029 | 0,1487 | 34,07 % | 29,53 % | 0,274 |
| B + SML/SMU/SME | 0,5487 | 0,8206 | 0,1327 | 33,49 % | 29,91 % | 0,282 | 0,8045 | 0,1469 | 33,07 % | 29,37 % | 0,256 |
| C + MLT-Sektoren | 0,5363 | 0,8219 | 0,1328 | 34,00 % | 30,47 % | 0,273 | 0,8045 | 0,1476 | 33,51 % | 29,40 % | 0,249 |
| D + WINDMI | 0,5380 | 0,8221 | 0,1326 | 34,02 % | 30,47 % | 0,276 | 0,8048 | 0,1473 | 33,69 % | 29,44 % | 0,250 |

**Jahreswerte (Schwelle 0,5, gleiches gemeinsames Testset):**

- Der Gewinn ist nicht in allen Jahren gleich. 2004 liegt B bei der AUC leicht unter A
  (AL 0,8197 gegenüber 0,8218, SML 0,8136 gegenüber 0,8176); C und D bleiben darüber
  (AL 0,8241 bzw. 0,8245, SML 0,8154).
- 2003 bringt den größten Effekt: Trefferquote AL 40,3 % (A) gegenüber 44,4–45,6 % (B–D).
- Die Trefferquote ≥ 15 min steigt in allen Jahren und Varianten. Im Jahr 2004 zum Beispiel
  AL von 22,86 % (A) auf 26,23–26,62 % (B–D).

**Grenzen und Einordnung:**

- **SML ist Merkmal und Zieldefinition.** Die SML-Onset-Liste basiert auf SML. Ergebnisse gegen
  SML sind deshalb nicht unabhängig; die AL-Ergebnisse und die getrennte 15-min-Vorlauf-Auswertung
  sind aussagekräftiger.
- **Kleiner Effekt.** Die AUC steigt um 0,001–0,004, der Brier-Score sinkt um 0,001–0,002. Bei
  gleichem Alarmvolumen bleiben die Trefferquoten fast identisch; der sichtbare Nutzen sind
  etwas weniger Fehlalarm-Episoden.
- **Schwelle auf Testdaten.** Die gleiche Alarmzahl wurde über eine auf 2002–2004 gewählte
  Schwelle erzwungen. Für einen späteren Einbau muss die Schwelle auf Trainings-/Validierungsdaten
  festgelegt und auf einem unabhängigen Testjahr geprüft werden.
- **Nur 2001 als Training.** Wie die Baseline kennt auch B–D nur ein Jahr. Mehr Trainingsjahre
  (Phase 2) sind nötig, bevor ein Mehrwert belastbar ist.
- **Keine Live-Daten.** SuperMAG liefert keine Echtzeitdaten und verlangt Login; die Rohdaten
  dürfen nicht weitergegeben werden. Phase 1 ist daher rein offline. Für Live-Magnetometer ist
  eine öffentliche Near-Real-Time-Quelle oder ein Proxy nötig (offen).
- **Datenlücken.** 0,4 % der Testschritte haben unvollständige Magnetometer- oder WINDMI-Werte
  und gehen im gemeinsamen Testset verloren. WINDMI startet 2001 aus dem Nullzustand.

**Reproduktion:**

```bash
# 1. OMNI 2001-2004 und SuperMAG-Onset-Listen nach /tmp/omni laden (Befehle in README)
# 2. SuperMAG-Indizes 2001-2004 lokal laden und auf 5 min aggregieren (ca. 5 min)
node scripts/fetch-supermag.mjs /tmp/omni
# 3. Varianten A-D trainieren und auf 2002-2004 vergleichen
node --experimental-strip-types scripts/compare-supermag.mts /tmp/omni
```

Ausgabe: `public/data/validation-supermag.json`; trainierte Gewichte nur lokal unter
`/tmp/omni/supermag-models.json`.

## Phase 2: Mehrjähriges Training und zeitliche Trennung (2001–2018)

Prüfung, ob der kleine Gewinn aus Phase 1 stabil bleibt. Dafür mehr Trainingsjahre und eine echte
zeitliche Trennung:

- **Training:** 2001–2013 (13 Jahre)
- **Validierung:** 2014–2015 (nur zur Wahl der Schwelle für gleiches Alarmvolumen)
- **Test:** 2016–2018 (3 Jahre, außerhalb von Training und Schwellenwahl)

Daten: OMNI 5-min und 1-min-AL, SuperMAG 1-min-Indizes (2001–2018, lokal aggregiert) und
SuperMAG-Onset-Liste. Modell, Merkmale und Optimierung sind sonst wie in Phase 1 (logistische
Regression, L2 0,001, Lernrate 0,5, 1500 Epochen, Standardisierung nur aus dem Training). WINDMI
läuft je Jahr mit den letzten 2 Tagen des Vorjahres als Aufwärmphase; 2001 hat 12 h Aufwärmphase.

**Kurzfassung:**

- Bei gleichem Alarmvolumen bleibt der Gewinn in der Gesamtauswertung erhalten. Auf dem Test
  2016–2018 steigt die Trefferquote AL von 31,67 % (A) auf 32,44–32,84 % (B–D) und SML von
  29,33 % auf 30,18–30,58 %. Die Fehlalarm-Episoden pro Tag sinken leicht (AL 0,212 →
  0,183–0,203; SML 0,171 → 0,149–0,158).
- Die Validierung 2014–2015 zeigt dasselbe Muster (AL 29,83 % → 31,10–31,49 %, SML 29,91 % →
  30,88–31,30 %). Die Schwellen wurden nur auf der Validierung gewählt und unverändert auf den
  Test angewendet.
- **C (+MLT-Sektoren) und D (+WINDMI) sind am besten.** C hat auf dem Test die wenigsten
  Fehlalarm-Episoden, D die höchste AUC und den niedrigsten Brier-Score. B (+SML/SMU/SME) bringt
  weniger und ist in Einzeljahren schwächer.
- **Befund:** Der Gewinn ist klein, aber über Validierung und unabhängigen Test hinweg konsistent.
  In einzelnen Jahren schwankt er: 2014 liegen B/C/D bei der Trefferquote (SML) leicht unter A,
  2016 liegt D bei SML knapp unter A, und 2018 liegt B bei der AUC leicht unter A. Insgesamt ist
  das Muster stabiler als in Phase 1, aber weiterhin kein großer Sprung.

**Datenumfang:**

| Zeitraum | Jahre | Samples (gemeinsam) | AL-Onsets | SML-Onsets |
| --- | ---: | ---: | ---: | ---: |
| Training | 13 | 1 366 787 (A), 1 364 106 (B/C), 1 364 010 (D) | 16 581 | 21 461 |
| Validierung | 2 | 210 142 | 2 534 | 3 304 |
| Test | 3 | 315 501 | 4 288 | 5 766 |

Im Test sind 315 501 Samples mit allen 24 Merkmalen vorhanden; das entspricht allen
Basissamples. Auswertbare Onsets (mit vollständigem 60-min-Fenster): Validierung AL 2 534 /
SML 3 303, Test AL 4 282 / SML 5 758.

**Schwellen für gleiches Alarmvolumen (auf Validierung gewählt):**

A: 0,500058 · B: 0,518342 · C: 0,512467 · D: 0,518235.

**Validierung 2014–2015 (gleiches Alarmvolumen):**

| Variante | AUC AL | Brier AL | Treffer AL | Treffer ≥ 15 min AL | Fehlalarm-Ep./Tag AL | AUC SML | Brier SML | Treffer SML | Treffer ≥ 15 min SML | Fehlalarm-Ep./Tag SML |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A Solarwind | 0,8253 | 0,0942 | 29,83 % | 26,87 % | 0,199 | 0,8170 | 0,1084 | 29,91 % | 26,31 % | 0,163 |
| B + SML/SMU/SME | 0,8287 | 0,0932 | 31,10 % | 27,94 % | 0,178 | 0,8190 | 0,1073 | 30,88 % | 27,16 % | 0,162 |
| C + MLT-Sektoren | 0,8304 | 0,0928 | 31,33 % | 28,45 % | 0,186 | 0,8198 | 0,1070 | 31,15 % | 27,31 % | 0,167 |
| D + WINDMI | 0,8308 | 0,0927 | 31,49 % | 28,37 % | 0,193 | 0,8196 | 0,1069 | 31,30 % | 27,49 % | 0,179 |

**Test 2016–2018 (gleiches Alarmvolumen, Schwelle aus Validierung):**

| Variante | AUC AL | Brier AL | Treffer AL | Treffer ≥ 15 min AL | Fehlalarm-Ep./Tag AL | AUC SML | Brier SML | Treffer SML | Treffer ≥ 15 min SML | Fehlalarm-Ep./Tag SML |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A Solarwind | 0,8403 | 0,0997 | 31,67 % | 28,30 % | 0,212 | 0,8217 | 0,1219 | 29,33 % | 25,60 % | 0,171 |
| B + SML/SMU/SME | 0,8412 | 0,0988 | 32,84 % | 29,47 % | 0,203 | 0,8222 | 0,1207 | 30,58 % | 26,92 % | 0,158 |
| C + MLT-Sektoren | 0,8432 | 0,0985 | 32,62 % | 29,31 % | 0,183 | 0,8233 | 0,1207 | 30,57 % | 26,83 % | 0,149 |
| D + WINDMI | 0,8434 | 0,0983 | 32,44 % | 29,12 % | 0,185 | 0,8232 | 0,1205 | 30,18 % | 26,45 % | 0,153 |

**Ergebnis bei fester Schwelle 0,5 auf dem Test 2016–2018 (zur Einordnung):**

| Variante | Treffer AL | Fehlalarm-Ep./Tag AL | Treffer SML | Fehlalarm-Ep./Tag SML |
| --- | ---: | ---: | ---: | ---: |
| A Solarwind | 31,67 % | 0,213 | 29,33 % | 0,172 |
| B + SML/SMU/SME | 34,91 % | 0,205 | 32,25 % | 0,164 |
| C + MLT-Sektoren | 34,14 % | 0,195 | 31,75 % | 0,156 |
| D + WINDMI | 34,24 % | 0,204 | 31,97 % | 0,162 |

**Jahreswerte (gleiches Alarmvolumen, Trefferquote / Fehlalarm-Ep./Tag):**

| Jahr | A AL | B AL | C AL | D AL | A SML | B SML | C SML | D SML |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2014 | 19,91 % / 0,137 | 19,36 % / 0,151 | 19,69 % / 0,151 | 20,46 % / 0,156 | 18,66 % / 0,115 | 17,60 % / 0,137 | 18,42 % / 0,123 | 18,91 % / 0,137 |
| 2015 | 35,38 % / 0,260 | 37,66 % / 0,206 | 37,85 % / 0,222 | 37,66 % / 0,230 | 36,56 % / 0,211 | 38,73 % / 0,186 | 38,68 % / 0,211 | 38,63 % / 0,222 |
| 2016 | 34,44 % / 0,238 | 35,00 % / 0,230 | 35,13 % / 0,227 | 34,94 % / 0,230 | 32,48 % / 0,205 | 32,87 % / 0,180 | 33,11 % / 0,200 | 32,44 % / 0,219 |
| 2017 | 36,11 % / 0,271 | 38,03 % / 0,260 | 37,73 % / 0,219 | 37,55 % / 0,225 | 33,86 % / 0,197 | 36,20 % / 0,184 | 35,84 % / 0,164 | 35,45 % / 0,164 |
| 2018 | 20,21 % / 0,126 | 21,09 % / 0,121 | 20,51 % / 0,101 | 20,31 % / 0,101 | 17,38 % / 0,110 | 18,16 % / 0,110 | 18,30 % / 0,082 | 18,38 % / 0,077 |

**Grenzen und Einordnung:**

- **Kleiner Effekt, aber konsistent in der Gesamtauswertung.** Die AUC steigt um 0,0005–0,003,
  der Brier-Score sinkt um 0,001–0,0014. Der praktisch sichtbare Nutzen sind etwas höhere
  Trefferquoten und weniger Fehlalarm-Episoden bei gleichem Alarmvolumen.
- **Einzeljahre schwanken.** 2014 sind B/C/D bei der SML-Trefferquote leicht schlechter als A;
  2016 liegt D bei SML knapp unter A. C und D sind über die Jahre am stabilsten.
- **Weiterhin nur 2001–2013 als Training,** jetzt aber mit mehreren Sonnenzyklus-Phasen. Der Test
  2016–2018 ist zeitlich getrennt und wurde nicht für die Schwellenwahl benutzt.
- **SML ist Merkmal und Zieldefinition.** Die SML-Ergebnisse sind nicht unabhängig; AL und die
  15-min-Vorlauf-Auswertung sind wichtiger.
- **Keine Live-Daten aus SuperMAG.** SuperMAG liefert keine Echtzeitdaten. Die App zeigt
  inzwischen Near-Real-Time-Magnetometer von FMI und USGS als reine Live-Anzeige; das
  Phase-2-Modell bleibt offline und ist nicht in der Live-App aktiv. Für einen Modelleinbau
  müssten erst eine feste, kalibrierte Schwelle und eine passende Lizenz geklärt werden.
- **Lokale Daten.** SuperMAG-Zeitreihen und die Phase-2-Gewichte bleiben lokal unter `/tmp/omni`
  (`supermag-phase2-models.json`); im Repository steht nur die aggregierte JSON.

**Reproduktion:**

```bash
# Zusätzlich zu Phase 1: OMNI 2001-2018 und SuperMAG-Onset-Listen nach /tmp/omni laden
node scripts/fetch-supermag.mjs /tmp/omni 2001-2018
node --experimental-strip-types scripts/compare-supermag-phase2.mts /tmp/omni
```

Ausgabe: `public/data/validation-supermag-phase2.json`. Der Lauf dauert wegen des Trainings auf
13 Jahren etwa 10–11 Minuten.

## Quellenprüfung: Near-Real-Time-Magnetometer (18.12.2026)

Für die Live-Anzeige wurden öffentliche Magnetometerquellen auf Latenz, CORS und Lizenz geprüft.
Die Messungen fanden am 18.12.2026 gegen 17:10–17:14 UTC statt. Eine zweite Prüfung am selben
Tag gegen 22:45 UTC erweiterte die Abdeckung (FMI-Bbox, USGS-Stationen SIT und SHU,
INTERMAGNET über BGS GIN/HAPI). Die Latenz ist die Differenz zwischen dem letzten gültigen
Messwert und der Abfragezeit. CORS wurde mit einem `Origin: https://example.com`-Header
geprüft. Header und Bedingungen können sich ändern.

| Quelle | Latenz und Auflösung (gemessen) | CORS | Lizenz | Bewertung |
| --- | --- | --- | --- | --- |
| **FMI Open Data WFS** (`opendata.fmi.fi/wfs`, `fmi::observations::magnetometer::simple`) | 1-min-Werte; letzter gültiger Wert 17:10 bei Abfrage 17:13 UTC, also etwa 3 min. 9 Stationen im Gebiet 20–30°E, 60–70°N (u. a. KEV, KIL, IVA, MAS, PEL, RAN, OUJ, MEK, HAN). | `Access-Control-Allow-Origin: *` | CC BY 4.0 | **Gewählt.** Direkt im Browser nutzbar, offene Lizenz. XML-Antwort mit `NaN`-Platzhaltern bis zur angefragten Endzeit; Filterung nötig. |
| **USGS Geomagnetism Web Service** (`geomag.usgs.gov/ws/data/`) | 1-min-Werte; BRW und CMO 17:08, DED 17:09 bei Abfrage 17:12 UTC, also etwa 3–4 min. | `*` | US Public Domain | **Gewählt.** Drei Alaska-Stationen (BRW, CMO, DED) mit `elements=X` und `type=variation`. Kanadische Stationen (RES, YKC) lehnt die API mit HTTP 422 ab. |
| **INTERMAGNET HAPI** (`imag-data.bgs.ac.uk/GIN_V1/hapi`) | 1-min-`reported`-Daten: HRN 17:08 (etwa 5 min), ABK und UPS 16:58 (etwa 15 min) bei Abfrage 17:13 UTC. | `*` | CC BY-NC 4.0, einzelne Institute mit eigenen Regeln | Technisch gut, aber **nur nicht-kommerziell**. HAPI weist Zeitfenster über `stopDate` mit Fehler 1405 ab; SOD meldete zuletzt 24.10.2026. Nicht eingebaut. |
| **WDC Kyoto HAPI** (`wdc.kugi.kyoto-u.ac.jp/hapi`) | Dst stündlich, letzter Wert 16:29:30 bei Abfrage 17:12 UTC (etwa 43 min). AE (`min_ae`, `min_ae_realtime`) lieferte für Dezember 2026 keine Daten; historische AE-Daten (z. B. 2024) funktionieren. | `*` | Nur wissenschaftliche Nutzung; keine kommerziellen Anwendungen | Als Live-Quelle **nicht geeignet**. |
| **GFZ Kp/Hp30 JSON-API** (`kp.gfz.de/app/json/`) | Hp30 letzter Wert 16:30 bei Abfrage 17:10 UTC (etwa 40 min), 30-min-Raster. | **Kein CORS-Header** (auch nicht bei OPTIONS) | CC BY 4.0 | Nur über Server-Proxy nutzbar. Kein Roh-Magnetometer, sondern ein Index. Nicht eingebaut. |
| **ESA SWE MAG-SWE-DAN** | Dokumentation: 1-s-Daten, etwa 5 min Latenz. | `*`, aber HAPI-Capabilities antworten mit HTTP 401 | S2P-SWE-Datenbedingungen; Registrierung/Token nötig | **Nicht anonym nutzbar.** Nicht eingebaut. |
| **TGO, SGO und IMAGE** | TGO-Realtime-Darstellungen öffentlich; ASCII-Digitaldaten passwortgeschützt. SGO-10-s-Datei ohne CORS; `space.fmi.fi`-Realtime-Textdatei ohne CORS. | Kein CORS bei `flux.phys.uit.no`, `space.fmi.fi`, `sgo.fi` | TGO/IG PAS/SOD teils CC BY-NC bzw. IMAGE-Regeln; FMI-Stationen CC BY 4.0 | Für eine statische Browser-App nicht direkt geeignet. FMI-Stationen werden über den FMI-WFS genutzt. |
| **NRCan FDSN dataselect** | Aktuelles 10-min-Fenster (RES, UFX) lieferte HTTP 204, keine Daten. | `*` | Weitergabe ohne Erlaubnis eingeschränkt | Nicht empfohlen. |
| **SuperMAG** | Keine Echtzeitdaten. | – | Rules of the Road: keine Weitergabe | Nur für die Offline-Phase 1/2. |

NOAA SWPC bietet im JSON-Dienst kein Bodenmagnetometer; die GOES-Magnetometer sind
weltraumgestützt, und Dst ist ein abgeleiteter Index. Beide ersetzen keine
Bodenmagnetometer.

**Entscheidung für die App (Stand 18.12.2026, erweitert):**

- Die Live-Anzeige nutzt drei Netze, alle ohne Schlüssel und ohne Proxy aus dem Browser abrufbar:
  - **FMI** (Finnland, WFS, CC BY 4.0): 12 Stationen im Gebiet 10–40°E, 55–72°N (u. a. KEV, MAS,
    KIL, IVA, MUO, PEL, RAN, OUJ, MEK, HAN, NUR, TAR). Am Prüftag etwa 3 Minuten Latenz.
  - **USGS** (Alaska, Geomagnetism Web Service, Public Domain): BRW, DED, CMO (etwa 3–4 Minuten
    Latenz) sowie SIT (Sitka, 57,06° N) und SHU (Shumagin, 55,35° N), die in der zweiten Prüfung
    je 121 Werte im 2-h-Fenster lieferten. Die 25 kanadischen Stationen lehnt der Dienst mit
    „Bad station id“ ab.
  - **INTERMAGNET über BGS GIN/HAPI** (Nordeuropa und Svalbard): SOD (Sodankylä), KIR (Kiruna),
    ABK (Abisko), LYC (Lycksele) und HRN (Hornsund), 1-Minuten-Werte, `best-avail`. In der
    zweiten Prüfung lieferten alle fünf Stationen 120 Werte im 2-h-Fenster; die Daten hinken je
    nach Station wenige Minuten bis etwa eine Stunde nach (das `stopDate` aus der
    HAPI-Info-Antwort begrenzt `time.max`, weil HAPI Zeitpunkte nach dem letzten Wert mit
    HTTP 400 ablehnt). Die Nutzung ist frei mit Quellenangabe für wissenschaftliche und
    nicht-kommerzielle Zwecke; die frühere Prüfung hatte INTERMAGNET wegen der
    CC-BY-NC-Bedingungen noch nicht eingebaut. Die Nutzungsbedingungen der Observatorien sind
    zu beachten.
- `src/lib/magnetometer.ts` lädt die letzten 2 Stunden, bildet ΔX als X-Komponente minus dem
  Median der ersten 10 Minuten und berechnet die Änderung der letzten 10 Minuten. Die FMI-Antwort
  wird mit `DOMParser` gelesen; `NaN`-Werte und fehlende Stationen werden verworfen. Die drei
  Netze werden parallel geladen und getrennt ausgewertet.
-   `src/components/LiveMagnetometers.tsx` zeigt die drei Netze in einem Raster mit
  Stationsauswahl, 2-Stunden-Kurve, Fehlermeldungen je Quelle und automatischer Aktualisierung
  alle 2 Minuten.
- Die drei Netze dienen der **Anzeige** der lokalen Unruhe (ΔX). Zusätzlich nutzt die
  **Boden-Substurmerkennung** einen eigenen Breitengrad-Ring aus sieben INTERMAGNET-Stationen
  (Abschnitt „Bodenbasierte Substurmerkennung mit einem Breitengrad-Ring“). Weder Anzeige noch
  Boden-Erkennung fließen in die Substurm-Wahrscheinlichkeit oder in WINDMI ein. Die spätere
  Offline-Prüfung einer 30-Minuten-Unruhe-Kennzahl (Abschnitt unten) fand für das
  Wahrscheinlichkeitsmodell keinen Nutzen; die Boden-Erkennung ist davon unabhängig.
- Pflicht zur Namensnennung: Finnish Meteorological Institute (CC BY 4.0), USGS Geomagnetism
  Program (Public Domain) und INTERMAGNET mit den Observatorien SOD, KIR, ABK, LYC, HRN und den
  sieben Stationen des Breitengrad-Rings (CMO, YKC, FCC, NAQ, ABK, LYC, SOD). Die Daten sind
  vorläufig; die App bleibt kein amtlicher Warndienst.

## Bodenbasierte Substurmerkennung mit einem Breitengrad-Ring (Test 2016)

Die App erkennt Substürme zusätzlich direkt am Boden: mit Magnetometern, die auf einem
geomagnetischen Breitengrad-Gürtel liegen. Vorbild ist der IL-Index (Newell & Gjerloev 2011):
die untere Einhüllende der horizontalen Störungen mehrerer Stationen im Polarlichtgürtel.
Die Erkennung ist unabhängig von der Wahrscheinlichkeit aus dem Sonnenwind und ändert weder
`src/lib/probabilistic.ts` noch WINDMI.

**Stationen (INTERMAGNET, 1-Minuten-X, „best-avail“ xyzf über BGS GIN/HAPI):**

| Code | Ort | Geografisch | Geomag. Breite (Dipol) | Länge |
| --- | --- | --- | ---: | ---: |
| CMO | College, Alaska | 64,87° N, 147,86° W | 65,7° | −147,9° |
| YKC | Yellowknife, Kanada | 62,48° N, 114,48° W | 68,5° | −114,5° |
| FCC | Fort Churchill, Kanada | 58,76° N, 94,09° W | 67,1° | −94,1° |
| NAQ | Narsarsuaq, Grönland | 61,17° N, 45,43° W | 68,9° | −45,4° |
| ABK | Abisko, Schweden | 68,36° N, 18,82° O | 66,4° | 18,8° |
| LYC | Lycksele, Schweden | 64,61° N, 18,75° O | 62,9° | 18,7° |
| SOD | Sodankylä, Finnland | 67,37° N, 26,63° O | 64,3° | 26,6° |

Die geomagnetische Breite ist eine Dipol-Näherung mit Pol bei 80,85° N, 72,76° W (wie in der
lokalen Sichtbarkeit). Die sieben Stationen liegen bei 62,9–68,9° geomagnetischer Breite
(„ein Breitengrad-Gürtel“) und verteilen sich über Längengrade von Alaska bis Skandinavien.
Koordinaten aus `https://imag-data.bgs.ac.uk/GIN_V1/GINForms2?request=ObservatoryDetails`
(abgerufen am 19.12.2026).

**Methode (kausal, `src/lib/ground-substorm.ts`):**

- Pro Station und Minute t: ΔX(t) = X(t) − Median(X über [t − 120 min, t − 60 min]).
  Mindestens 30 gültige Werte im 61-Werte-Fenster; der Abstand von 60 min hält die
  Onset-Bucht aus der Referenz heraus. X ist die Nordkomponente (xyzf).
- Index IL(t) = Minimum von ΔX(t) über alle Stationen mit gültigem Wert; mindestens 3
  Stationen nötig. IL ist stark negativ, wenn der Polarlicht-Elektrojet über einer Station
  liegt (negative Bucht).
- Boden-Onsets: dieselben Regeln wie für AL (Newell & Gjerloev 2011, wie in
  `scripts/evaluate-live-log.mts`): Abfall um mehr als 15/30/45 nT in 1/2/3 min und mittlere
  Abnahme um mehr als 100 nT in den folgenden 26 min (mindestens 21 gültige Werte), 30 min
  Sperrzeit. Ein Onset wird also erst nach etwa 30 min bestätigt; die gemeldete Zeit ist der
  Beginn des Abfalls.
- Live-Anzeige: 6-Stunden-Fenster, IL-Kurve über 3 h, Status (Onset in den letzten 90 min bis
  zum letzten gültigen Wert), Liste der Onsets und ΔX je Station. Fehlende oder verspätete
  Stationen fallen automatisch aus dem Index; der letzte gemeinsame Wert wird mit Alter
  angezeigt. Aktualisierung alle 2 Minuten.

**Daten und Prüfung:**

- Zeitraum: Kalenderjahr 2016 (527 040 Minuten). Daten: `<code>/best-avail/PT1M/xyzf` über
  BGS GIN/HAPI, pro Station und Monat geladen; Rohdaten nur lokal unter `/tmp/ring2016`
  (nicht im Repository).
- Referenz: OMNI 1-min-AL (`al1m_2016.csv`, CDAWeb HAPI); AL-Onsets mit denselben
  Newell-&-Gjerloev-Regeln (1 603 im Jahr, 1 600 nach 2 h Einschwingzeit).
- Vergleich: ein AL-Onset gilt als erkannt, wenn ein Boden-Onset innerhalb von ±15 min liegt.
  Zusätzlich: Anteil der Boden-Onsets mit AL-Onset (±15 min) und Pearson-Korrelation von IL
  und AL auf gemeinsamen gültigen Minuten.

**Ergebnis 2016:**

| Kennzahl | Wert |
| --- | ---: |
| Auswertbare AL-Onsets | 1 600 |
| Davon mit Boden-Onset ±15 min erkannt | 758 (47,4 %) |
| Boden-Onsets insgesamt | 1 151 |
| Davon mit AL-Onset ±15 min | 757 (65,8 %) |
| Median Zeitversatz Boden minus AL | 0 min |
| Korrelation IL–AL | 0,739 |
| Gültige IL-Minuten | 526 908 (99,97 %) |

Gültige ΔX-Anteile der Stationen: CMO 99,9 %, YKC 99,6 %, FCC 97,8 %, NAQ 99,96 %, ABK 99,97 %,
LYC 99,97 %, SOD 99,97 %. Monatliche Trefferquote 33,8 % (Dezember) bis 54,6 % (Juli);
Korrelation je Monat 0,68–0,79.

**Einordnung:**

- IL aus sieben Stationen ist nur eine Näherung des globalen AL (das aus mehr Stationen und
  mit ruhigem Tagesgang-Baseline gebildet wird). Deshalb liegt die Korrelation bei 0,74 und
  nicht höher; ein Teil der AL-Onsets findet in Längensektoren statt, die der Ring nicht
  abdeckt (Asien, Südatlantik).
- Die 30-Minuten-Bestätigung und der 30-min-Abstand zur Baseline führen zu einer Mindestlatenz;
  die gemeldete Onset-Zeit passt im Median auf 0 min zu AL, die Bestätigung erfolgt aber erst
  nach etwa 30 min.
- 394 Boden-Onsets (34 %) haben keinen AL-Onset innerhalb von ±15 min. Das können lokale
  Buchten, Fehlalarme durch einzelne Stationen oder Onsets sein, die die AL-Kriterien nicht
  erfüllen. Die Erkennung ist kein amtlicher Nachweis.
- Einzelne Stationen melden zeitweise verspätet: am 19.12.2026 endeten YKC und FCC etwa 1–1,5 Tage
  früher als die übrigen Stationen; im laufenden Betrieb werden sie dann nicht verwendet.
- Reproduktion: `node --experimental-strip-types scripts/validate-ground-substorm.mts
  --ring-dir /tmp/ring2016 --omni-dir /tmp/omni --year 2016`; Ausgabe
  `public/data/validation-ground-substorm.json` (wird im Tab „Prüfung“ angezeigt).

## Gegenprobe: Stürme G1–G5 (2023–2026)

Das Wahrscheinlichkeitsmodell (Version 3.0.0) wurde auf 2001–2019 trainiert und auf
2022–2024 getestet. Die Stürme 2023–2024 liegen im Testzeitraum, die von 2025–2026 danach;
alle liegen außerhalb des Trainingszeitraums 2001–2019. Für 2019–2024 nutzt Version 3.0.0
ACE-Sonnenwind und Kyoto-AL, also dieselbe Datenart wie die Gegenprobe. Die Gegenprobe ist
deshalb keine unabhängige Validierung. Sie prüft die Stürme aus dem aktuellen Sonnenzyklus
(2023 bis Dezember 2026), ohne WINDMI oder das Wahrscheinlichkeitsmodell zu verändern. Sie
umfasst alle Stürme ab Stufe G1 und ist nach Stufe getrennt, um zu sehen, wo die Modelle
zuverlässig arbeiten. Sie ist als eigene Seiten in der App abgebildet: `/sturm` mit einer
Übersicht (Summentabelle je Stufe, Tabelle je Stufe) und `/sturm/<slug>` je Sturm (Link im
Kopf der App und im Tab „Prüfung“).

**Auswahl:**

- Grundlage ist der Kp-Index von GFZ Potsdam (`https://kp.gfz.de/app/json/`, CC BY 4.0) ab
  1.1.2023. Ein Slot zählt ab Kp ≥ 5− (GFZ 4,67). Dieselbe Regel gilt für alle Stufen.
- Slots mit höchstens 12 h Abstand werden zu einem Sturm zusammengefasst. Die Stufe ist die
  höchste Kp-Stufe im Sturm: G1 ab 5− (4,67), G2 ab 6− (5,67), G3 ab 7− (6,67), G4 ab 8−
  (7,67), G5 ab 9,0.
- Gefunden: 183 Stürme (110 G1, 43 G2, 18 G3, 11 G4, 1 G5). Der Mai-2024-Sturm (G5, Kp 9)
  ist der einzige Sturm, der streng größer als G4 ist.
- 4 G1-Stürme werden übersprungen, weil ACE-Daten fehlen (15.01.2023 21:00 UTC, 12.09.2023,
  17.12.2023, 18.12.2023; jeweils weniger als 60 % der 5-Minuten-Bins belegt). Ausgewertet:
  179 Stürme (106 G1, 43 G2, 18 G3, 11 G4, 1 G5). Die übersprungenen Stürme stehen im Index
  unter `skipped`.
- Beginnen zwei Stürme am selben UTC-Tag, tragen beide die Startstunde im Link (z. B.
  `2023-01-15-00` und `2023-01-15-21`); das betrifft 6 Tage.
- Drei Adressen der früheren G4/G5-Auswahl haben sich geändert: `/sturm/2023-03-24`,
  `/sturm/2024-08-12` und `/sturm/2025-04-16` heißen jetzt `/sturm/2023-03-23`,
  `/sturm/2024-08-11` und `/sturm/2025-04-15`. Die alten Adressen werden als statische
  Weiterleitungsseiten erzeugt (Meta-Refresh, JavaScript und Link) und stehen im Index unter
  `aliases` sowie auf `/sturm` unter „Frühere Adressen“.
- Zeitfenster je Sturm: 24 h vor dem ersten hohen Kp-Slot bis 21 h nach dem letzten hohen
  Kp-Slot (auch für Einschwingzeit von WINDMI und 4 h Merkmalsgeschichte). Weil die Regel
  für alle Stufen gleich ist, können bei G4/G5 tiefer gestufte Slots im Abstand von höchstens
  12 h zum Sturm gehören. Die Fenster und Zahlen der G4/G5-Stürme wurden daher gegenüber der
  früheren Auswahl nur ab G4 neu berechnet.

**Daten (alle öffentlich, keine Anmeldung):**

- **Sonnenwind:** ACE-1-Minuten-Echtzeitdaten (MAG und SWEPAM) aus dem NOAA-SWPC-Archiv
  über NASA Solarsoft (`https://sohoftp.nascom.nasa.gov/sdb/goes/ace/daily/`). By/Bz in GSM,
  Geschwindigkeit in km/s, Dichte in cm⁻³.
- **AL und Dst:** WDC for Geomagnetism, Kyoto, HAPI (`min_ae`, `hour_dst`, vorläufig).
- **Kp:** GFZ Potsdam (CC BY 4.0).
- CDAWeb/OMNI war bei der Erstellung am 19.12.2026 aus der Arbeitsumgebung nicht erreichbar.
  Deshalb ACE-Echtzeitdaten statt OMNI-Historie. Jede ACE-Minute wird mit derselben Formel wie
  in der Live-App auf Erde verschoben, `(1,5·10⁹ m − 10 R_E)/v`, und zu 5-Minuten-Mitteln
  gebinnt. Kurze Lücken (≤ 30 min) werden vorwärts gefüllt. Das ist eine Näherung und keine
  OMNI-Korrektur auf die Magnetopause; die Daten sind vorläufig.
- Beobachtetes AL: 1-Minuten-AL aus Kyoto, zu 5-Minuten-Mitteln gemittelt; Onsets nach den
  Newell-&-Gjerloev-Regeln wie im Projekt.

**Modelle:**

- **WINDMI:** nominelle Parameter (Mays et al. 2009), gleichgerichtete v·Bs-Kopplung,
  λ_AL = 3275 A/nT, Start aus dem Ruhezustand am Fensterbeginn; Kennzahlen nach 12 h
  Einschwingzeit gegen das beobachtete AL (ARV = mittlerer quadratischer Fehler durch
  AL-Varianz, Korrelation, RMSE, Minimum).
- **Wahrscheinlichkeitsmodell 3.0.0:** unverändert für diese Gegenprobe, 10 Merkmale aus den
  jeweils letzten 4 h, 5-Minuten-Raster. Zielgröße: AL-Onset innerhalb der nächsten 60 min.
  Alarm bei Wahrscheinlichkeit ≥ 0,5; Trefferquote auf Onset-Ebene (Alarm in den 60 min davor),
  Fehlalarm-Episoden pro Tag, Alarmstunden, ROC-AUC, Brier-Score.

**Ergebnis nach Stufe (179 Stürme):**

| Stufe | Stürme | Kp max | Median ARV | ARV ≤ 1 | Median r | Median AUC | Median Brier | Median Onsets erkannt | Median Basisrate | Median Alarm-h | Median Fehlalarm/Tag |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| G5 | 1 | 9 | 5,28 | 0/1 (0 %) | 0,46 | 0,861 | 0,179 | 94 % | 52 % | 52,7 | 0,00 |
| G4 | 11 | 8− bis 9− | 0,83 | 6/11 (55 %) | 0,64 | 0,754 | 0,223 | 59 % | 37 % | 14,7 | 0,00 |
| G3 | 18 | 7− bis 7+ | 0,82 | 13/18 (72 %) | 0,66 | 0,769 | 0,212 | 50 % | 38 % | 10,8 | 0,00 |
| G2 | 43 | 6− bis 6+ | 0,83 | 29/43 (67 %) | 0,68 | 0,746 | 0,199 | 46 % | 31 % | 6,7 | 0,49 |
| G1 | 106 | 5− bis 5+ | 0,98 | 55/106 (52 %) | 0,67 | 0,722 | 0,195 | 30 % | 31 % | 3,3 | 0,00 |
| alle | 179 | 5− bis 9 | 0,91 | 103/179 (58 %) | 0,67 | 0,739 | 0,198 | 41 % | 33 % | 4,7 | 0,00 |

Median je Stufe (Wahrscheinlichkeitsmodell 3.0.0). Spannen über alle Stürme: ARV 0,20 bis
5,28; r 0,12 bis 0,91; AUC je Sturm 0,45 bis 0,96; Brier 0,057 bis 0,408; Basisrate 6,7 % bis
70,1 %; Onsets erkannt 0 % bis 100 %; Alarmzeit 0 bis 55,9 h; Fehlalarme 0 bis 2,93 pro Tag.
19 Stürme (überwiegend G1) erreichen 0 % erkannte Onsets. Bei 6 Stürmen liegt die AUC unter
0,5 (5 G1, 1 G4: 24.03.2024).

**G4/G5 im Einzelnen (12 Stürme):**

| Sturm (UTC) | Stufe | Kp max | Dst min | AL min beob. | AL min Modell | ARV | r | AUC | Brier | Onsets erkannt | Alarm-h | Fehlalarm/Tag |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 23.–24.03.2023 | G4 | 8 | −163 | −1641 | −1129 | 0,67 | 0,67 | 0,726 | 0,280 | 48,6 % (17/35) | 12,3 | 0,00 |
| 23.–24.04.2023 | G4 | 8+ | −213 | −1675 | −2568 | 2,26 | 0,36 | 0,822 | 0,179 | 40,6 % (13/32) | 7,9 | 0,00 |
| 24.–25.03.2024 | G4 | 8+ | −128 | −2549 | −1817 | 1,04 | 0,56 | 0,480 | 0,276 | 59,1 % (13/22) | 23,3 | 2,18 |
| 10.–12.05.2024 | G5 | 9 | −406 | −3338 | −6089 | 5,28 | 0,46 | 0,861 | 0,180 | 94,0 % (47/50) | 52,7 | 0,00 |
| 28.06.2024 | G4 | 8− | −107 | −1191 | −1014 | 0,67 | 0,82 | 0,813 | 0,223 | 42,1 % (8/19) | 4,5 | 0,00 |
| 11.–13.08.2024 | G4 | 8 | −188 | −1377 | −1377 | 0,56 | 0,73 | 0,873 | 0,128 | 65,4 % (17/26) | 14,7 | 0,00 |
| 10.–11.10.2024 | G4 | 9− | −333 | −3226 | −3972 | 2,67 | 0,46 | 0,850 | 0,145 | 68,8 % (22/32) | 17,9 | 0,00 |
| 01.01.2025 | G4 | 8 | −212 | −2013 | −1496 | 1,53 | 0,20 | 0,745 | 0,244 | 16,7 % (5/30) | 6,0 | 0,00 |
| 15.–17.04.2025 | G4 | 8− | −138 | −1186 | −1014 | 0,68 | 0,66 | 0,566 | 0,147 | 23,8 % (5/21) | 4,3 | 0,69 |
| 01.–03.06.2025 | G4 | 8− | −119 | −1930 | −1169 | 0,83 | 0,64 | 0,706 | 0,238 | 77,6 % (52/67) | 52,8 | 0,47 |
| 12.–13.11.2025 | G4 | 9− | −217 | −3328 | −2662 | 0,83 | 0,66 | 0,849 | 0,158 | 61,0 % (25/41) | 19,5 | 0,00 |
| 19.–21.01.2026 | G4 | 9− | −236 | −3498 | −2432 | 1,06 | 0,53 | 0,754 | 0,239 | 59,0 % (36/61) | 30,1 | 0,00 |

AL, Dst in nT. Dst aus Kyoto-Stundenwerten (vorläufig). Alle 179 Stürme stehen mit Zeitreihen
unter `/sturm`.

**Befunde – wo die Modelle zuverlässig arbeiten:**

- **WINDMI am zuverlässigsten bei G2 und G3.** Median-ARV 0,83 (G2) und 0,82 (G3), Median-r
  0,68 und 0,66; ARV ≤ 1 bei 67 % (29/43) bzw. 72 % (13/18) der Stürme. In dieser Stärke ist
  die AL-Schwankung klar über dem Rauschen, und die Amplitude passt meist. Bei G3 sagt das
  Modell allerdings in 4 von 18 Stürmen eine tiefere Spitze voraus als beobachtet, in 14
  eine flachere.
- **G1 ist schwächer, obwohl die Korrelation gut ist.** Median-ARV 0,98, nur 52 % (55/106)
  mit ARV ≤ 1, obwohl Median-r 0,67 ist. Grund: In schwachen Stürmen ist die beobachtete
  AL-Varianz im Fenster klein (24 h vor und 21 h nach dem Sturm eingeschlossen). Kleine
  absolute Fehler ergeben dann einen hohen ARV; einzelne Stürme streuen von 0,25 bis 2,63.
  Die Rangordnung stimmt also meist, die Amplitude ist bei G1 aber nicht verlässlich.
- **G4 schwankt stark, G5 fällt aus.** Bei G4 ist der Median-ARV 0,83, aber 5 von 11 Stürmen
  liegen über 1 (April 2023: 2,26; Oktober 2024: 2,67). Bei G5 sagt WINDMI −6089 nT voraus,
  beobachtet sind −3338 nT (ARV 5,28, r 0,46). Die feste Umrechnung λ_AL = 3275 A/nT stammt
  vom Sturm im Oktober 2000; für extreme Stürme ist WINDMI nicht validiert. Über alle Stufen
  bleibt die Modellspitze bei 170 von 179 Stürmen flacher als beobachtet; nur bei 9 Stürmen
  (1 G1, 1 G2, 4 G3, 2 G4, 1 G5) ist sie tiefer.
- **Wahrscheinlichkeitsmodell (Version 3.0.0): Rangordnung stabil, Schwelle wirkt je Stufe
  verschieden.** Der Median-AUC liegt bei G1 bis G4 nahe beieinander (0,722 bis 0,769), bei
  G5 bei 0,861. Je Sturm schwankt die AUC von 0,45 bis 0,96 (unter 0,5 bei 6 von 179 Stürmen:
  5 G1, 1 G4). Der Median-Brier-Score liegt bei G1 bis G4 zwischen 0,195 und 0,223, bei G5
  bei 0,179. Die Trefferquote steigt von 30 % (G1) über 46 % (G2), 50 % (G3) und 59 % (G4)
  auf 94 % (G5), weil auch die Basisrate von 31 % auf 38 % und 52 % zunimmt. Gleichzeitig
  wächst die Median-Alarmzeit von 3,3 h (G1) über 6,7 h (G2), 10,8 h (G3) und 14,7 h (G4)
  auf 52,7 h (G5). Bei G1 und G2 ist die feste Schwelle 0,5 also eher sparsam, bei G3 bis G5
  warnt das Modell einen großen Teil des Fensters. Die Median-Fehlalarme pro Tag sind bei G1,
  G3, G4 und G5 0, bei G2 0,49; die größten Werte sind 2,93 pro Tag (G1) und 2,18 pro Tag
  (24.03.2024). 19 Stürme (überwiegend G1) erreichen 0 % erkannte Onsets. Onsets erkannt sind
  deshalb für sich allein kein Maß für Zuverlässigkeit. Mit Version 2.0.0 (Training
  2001–2013) lagen die Median-AUC-Werte ähnlich (0,720 bis 0,769); die Trefferquoten und
  Alarmzeiten ändern sich je Sturm leicht.
- **Datenunsicherheit und Nähe zum Training:** ACE-Echtzeitdaten und die genäherte
  Verschiebung auf Erde können Zeitpunkte um einige Minuten verschieben; Kyoto-AL/Dst sind
  vorläufig. 4 G1-Stürme fehlen wegen großer ACE-Lücken. Die Stürme 2023–2024 fallen in den
  Testzeitraum 2022–2024, die von 2025–2026 liegen danach; alle liegen außerhalb des
  Trainingszeitraums 2001–2019. Version 3.0.0 nutzt für 2019–2024 ACE-Sonnenwind und
  Kyoto-AL, also dieselbe Datenart wie die Gegenprobe. Die Werte sind deshalb eine
  Gegenprobe, keine unabhängige Validierung gegen OMNI. Bei späterer Verfügbarkeit von OMNI
  5-min kann der Lauf mit derselben Methodik wiederholt werden.

**Reproduktion:**

```bash
npm run storms:build
# oder: node --experimental-strip-types scripts/build-storm-replay.mts
```

Das Skript lädt GFZ-Kp, ACE-Tagesdateien und Kyoto-AL/Dst (Cache `/tmp/storm-replay`;
Kyoto-Dateien sind mit ihrem Zeitbereich im Namen abgelegt), rechnet WINDMI und das
Wahrscheinlichkeitsmodell und schreibt `public/data/storms/index.json` sowie je Sturm
`public/data/storms/<slug>.json` (5-Minuten-Zeitreihen und Kennzahlen). Zu Beginn löscht es
alte Sturmdateien; übersprungene Stürme stehen im Index unter `skipped`. Die Seiten `/sturm`
und `/sturm/<slug>` werden beim nächsten Build statisch erzeugt.

## Offline-Prüfung: Einfache Magnetometer-Unruhe-Kennzahl (FMI + USGS, 2010–2018)

Offline geprüft, ob eine einfache Unruhe-Kennzahl aus FMI- und USGS-Magnetometerdaten die
Substurm-Wahrscheinlichkeit zusätzlich zum Solarwind-Modell verbessert. Dafür wurde nichts an der
Live-Prognose, an `src/lib/probabilistic.ts` oder an der Live-Anzeige geändert.

**Kurzfassung:**

- Die Kennzahl allein trennt Onset-Zeiten von ruhigen Zeiten recht gut (ROC-AUC im Test 0,76–0,78),
  ist aber stark redundant mit dem Solarwind.
- Zusätzlich zum Solarwind-Modell bringt sie praktisch keinen Gewinn: Die AUC steigt im Test um
  höchstens 0,0005 (nur USGS) bzw. 0,0002 (FMI + USGS), der Brier-Score wird minimal schlechter.
- Bei gleichem Alarmvolumen steigt die AL-Trefferquote von 34,12 % auf 34,61 % (FMI + USGS) bzw.
  34,73 % (nur USGS); die Fehlalarm-Episoden pro Tag steigen leicht von 0,228 auf 0,235 bzw. 0,240.
  Nur FMI bringt praktisch nichts (AUC und Trefferquote unverändert).
- Der kleine Effekt ist nicht stabil: 2016 und 2017 etwas besser, 2018 schlechter; in der
  Validierung 2014–2015 nur +0,0009 AUC (AL).
- **Befund:** Die einfache 30-Minuten-Spannweite ist als Ergänzung nicht sinnvoll. Das Live-Modell
  bleibt beim Solarwind; die Magnetometer der drei Netze bleiben in der App reine Anzeige. Die
  spätere Boden-Substurmerkennung mit dem Breitengrad-Ring ist davon unabhängig und ebenfalls
  nicht Teil des Wahrscheinlichkeitsmodells.

### Daten und Methode

- **Zeitraum:** 2010–2018. Training 2010–2013 (4 Jahre), Validierung 2014–2015 (nur
  Schwellenwahl), Test 2016–2018 (out of sample). Die kürzeren Trainingsjahre sind nötig, weil
  die USGS-Historie erst ab 2010 nutzbar ist; Phase 2 trainierte über 2001–2013.
- **FMI:** IMAGE-Archiv, 1-Minuten-X der Stationen KEV, KIL, IVA, MAS, PEL (CC BY 4.0), über
  `space.fmi.fi/image/www/data_download.php` mit `format=text2&sample_rate=60`.
- **USGS:** 1-Minuten-X der USGS-Observatorien BRW, CMO und DED. Der USGS-Webdienst liefert die
  Historie 2010–2018 über `data_host=cwbp2.usgs.gov`; der Standardhost war für 2016–2019 leer,
  und der Abruf über neun Jahre war sehr langsam. Deshalb wurden dieselben USGS-Stationen über
  INTERMAGNET HAPI geladen (`dataset=BRW|CMO|DED/best-avail/PT1M/xyzf`, CC BY-NC 4.0, nur
  nicht-kommerzielle Offline-Forschung). DED beginnt 2011; 2010 stehen BRW und CMO zur Verfügung.
  Die Rohdaten liegen nur lokal unter `/tmp/omni`, nicht im Repository.
- **Unruhe-Kennzahl (kausal):** Pro Station Spannweite `max(X) − min(X)` über die letzten 30
  Minuten einschließlich `t`. `fmi_unrest` = Mittel über FMI-Stationen mit mindestens 18 gültigen
  Minuten; `usgs_unrest` = Mittel über USGS-Stationen mit mindestens 18 gültigen Minuten;
  `mag_unrest` = Mittel über alle verfügbaren FMI- und USGS-Stationen (mindestens 5 Stationen,
  davon mindestens 2 FMI und 1 USGS).
- **Modell:** dieselben 10 Solarwind-Merkmale wie Phase 2 (Variante A), logistische Regression,
  L2 0,001, Lernrate 0,5, 1500 Epochen, Standardisierung nur aus dem Training. Verglichen werden
  A (Solarwind), A + FMI, A + USGS und A + FMI/USGS. Ziel und Onset-Listen sind wie in Phase 2:
  Onset in `(t, t+60 min]`, AL aus 1-min-AL und SML aus der SuperMAG-`newell`-Liste.
- **Fairer Vergleich:** Alle Varianten werden auf denselben 5-Minuten-Schritten mit vollständigen
  10 Solarwind-Merkmalen und allen drei Magnetometer-Kennzahlen ausgewertet. Schwellen werden
  auf der Validierung so gewählt, dass das Alarmvolumen gleich dem von A bei 0,5 ist, und dann
  unverändert auf den Test angewendet.

**Datenumfang (gemeinsame gültige Samples):**

| Zeitraum | Jahre | Samples | AL-Onsets | SML-Onsets |
| --- | ---: | ---: | ---: | ---: |
| Training | 2010–2013 | 412 715 | 3 756 | 4 883 |
| Validierung | 2014–2015 | 210 142 | 2 534 | 3 304 |
| Test | 2016–2018 | 314 998 | 4 288 | 5 766 |

Auswertbare Onsets mit vollständigem 60-min-Fenster: Validierung AL 2 534 / SML 3 303; Test AL
4 282 / SML 5 758. Die gemeinsame Abdeckung liegt 2010 bei 96,7 %, 2011 bei 96,1 % und 2012–2018
bei über 99 % der 5-Minuten-Schritte.

**Ergebnis Validierung 2014–2015 (gleiches Alarmvolumen):**

| Variante | AUC AL | Brier AL | Treffer AL | Treffer ≥ 15 min AL | Fehlalarm-Ep./Tag AL | AUC SML | Treffer SML | Fehlalarm-Ep./Tag SML |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A Solarwind | 0,8262 | 0,0945 | 33,07 % | 29,60 % | 0,216 | 0,8176 | 33,06 % | 0,192 |
| A + FMI | 0,8263 | 0,0945 | 33,07 % | 29,60 % | 0,218 | 0,8176 | 33,06 % | 0,193 |
| A + USGS | 0,8277 | 0,0944 | 33,07 % | 29,79 % | 0,233 | 0,8188 | 33,18 % | 0,188 |
| A + FMI/USGS | 0,8271 | 0,0945 | 33,15 % | 29,68 % | 0,218 | 0,8184 | 33,06 % | 0,184 |

**Ergebnis Test 2016–2018 (gleiches Alarmvolumen, Schwelle aus Validierung):**

| Variante | AUC AL | Brier AL | Treffer AL | Treffer ≥ 15 min AL | Fehlalarm-Ep./Tag AL | AUC SML | Brier SML | Treffer SML | Fehlalarm-Ep./Tag SML |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A Solarwind | 0,8412 | 0,1000 | 34,12 % | 30,34 % | 0,228 | 0,8224 | 0,1223 | 31,73 % | 0,182 |
| A + FMI | 0,8412 | 0,1000 | 34,07 % | 30,31 % | 0,229 | 0,8225 | 0,1223 | 31,73 % | 0,183 |
| A + USGS | 0,8417 | 0,1001 | 34,73 % | 31,13 % | 0,240 | 0,8222 | 0,1225 | 32,20 % | 0,193 |
| A + FMI/USGS | 0,8414 | 0,1001 | 34,61 % | 30,90 % | 0,235 | 0,8225 | 0,1225 | 32,11 % | 0,193 |

Die Schwellen lagen bei 0,500011 (A), 0,500199 (FMI), 0,50186 (USGS) und 0,500335 (FMI/USGS).

**Einordnung der Kennzahl:**

- **Allein brauchbar, aber redundant:** Univariate ROC-AUC im Test für `mag_unrest` 0,7756 (AL)
  und 0,7553 (SML); FMI allein 0,7557 / 0,7472, USGS allein 0,7613 / 0,7326. Im Modell erhält
  die Kennzahl nur kleine standardisierte Gewichte: FMI +0,003, USGS +0,069, FMI/USGS +0,052
  (zum Vergleich: Bz-südwärts 60 min +0,866, Geschwindigkeit 60 min +0,799).
- **Nicht stabil über die Jahre:** AL-Trefferquote bei gleichem Alarmvolumen 2014: A 22,66 %,
  FMI/USGS 22,33 %, USGS 22,44 %; 2015: 38,89 % / 39,08 % / 38,95 %; 2016: 37,19 % / 37,88 % /
  37,82 %; 2017: 38,28 % / 38,94 % / 39,18 %; 2018: 22,66 % / 22,56 % / 22,17 %. Die
  Fehlalarm-Episoden steigen bei USGS vor allem 2015 (0,260 → 0,288/Tag) und 2016 (0,243 →
  0,287/Tag).
- **Grenzen:** Nur eine einfache Indexdefinition (30-min-Spannweite) und nur 4 Trainingsjahre.
  Andere Kennzahlen (z. B. lokale AL-ähnliche Buchtiefe oder Basislinien-entfernte Störungen)
  oder ein längeres Training mit früheren USGS-Daten könnten anders abschneiden. Für den
  vorliegenden einfachen Ansatz reicht der Gewinn nicht für einen Modelleinbau.

**Reproduktion:**

```bash
node --experimental-strip-types scripts/download-magnetometer-history.mts /tmp/omni
node --experimental-strip-types scripts/compare-magnetometer-index.mts /tmp/omni
```

Das Download-Skript lädt FMI-IMAGE (2010–2018) und USGS über INTERMAGNET HAPI (BRW/CMO
2010–2018, DED 2011–2018) nach `/tmp/omni`. Vollständige Dateien werden übersprungen;
`--force` lädt sie neu. Dazu braucht der Vergleichslauf noch die OMNI-, AL- und
SuperMAG-Onset-Dateien (2010–2018), deren Download in `README.md` beschrieben ist.

Ausgabe: `public/data/validation-magnetometer-index.json`. Die Rohdaten (FMI-IMAGE-CSV je Jahr,
USGS-HAPI-CSV je Station/Jahr, OMNI/AL/SuperMAG-Onsets) liegen lokal unter `/tmp/omni`.

## Substurm-Onset-Prognose (Phase 4, eingefroren)

Die Kachel „Substurm-Onset-Prognose“ im Tab Live-Vorhersage nutzt ein eigenes, eingefrorenes
Modell aus dem Quellprojekt `substorm-onset-forecast`: LightGBM und XGBoost, je 300 Bäume,
64 kausale Features, Horizonte 15/30/60 min. Die sechs Booster und das bereinigte Manifest
liegen unverändert unter `public/models/substorm-onset/`; Dateigrößen und
SHA-256-Prüfsummen stehen in `live_models.json["files"]` und werden von
`tests/substorm-onset.test.ts` geprüft.

- **Herkunft:** eingefrorener Phase-4-Lauf (`train-live-models`, Refit nur auf
  Entwicklungsdaten). Labels: ausschließlich Newell & Gjerloev (2011), Training bis exklusiv
  `2023-12-31T21:00:00Z`; Kalibrierung (`isotonic_linear`, 365 Tage) und Schwellen nutzen nur
  Entwicklungsdaten. Der Holdout `2024-01-01` bis `2026-10-31T23:00:00Z` wurde im Quellprojekt
  einmalig ausgewertet und in diesem Repository nicht neu ausgewertet. Die eingefrorene Prüfung
  im Manifest stimmt mit dem eingefrorenen Modell überein (`matches_frozen_final_model: true`,
  maximale Schwellenabweichung 0.0). Die aggregierten Holdout- und Kalibrierkennzahlen stehen
  in `public/data/onset-holdout.json`; erzeugt mit `scripts/build-onset-holdout.mjs` aus
  `data/reports/phase3/phase3_holdout.json` des Quellprojekts, ohne Rohdaten, Labels oder
  lokale Pfade.
- **Port-Parität:** Die TypeScript-Pipeline (`src/lib/substorm-onset-features.ts`,
  `src/lib/substorm-onset-models.ts`) ist gegen die Python-Referenz geprüft. Der Test
  `tests/substorm-onset.test.ts` vergleicht L1-Shift, 64 Features, Qualitätswerte, rohe
  Margins (Toleranz 5e-3 + 1e-5·|Margin|) und kalibrierte Wahrscheinlichkeiten (Toleranz
  2e-4) mit `tests/fixtures/substormOnsetGolden.json`, einschließlich des Falls mit
  tatsächlichem `proton_vx_gse` gegenüber dem `-speed`-Rückfall.
- **Holdout- und Kalibrierkennzahlen (eingefroren, nicht neu berechnet):** Der Holdout
  `2024-01-01T00:00:00Z` bis `2026-10-31T23:00:00Z` (letzte Ausgabezeit
  `2026-10-31T22:59:00Z`) umfasst 1.490.340 Ausgabeminuten und 5.078 Onsets (Labels nur
  Newell & Gjerloev 2011) und wurde einmalig ausgewertet (`evaluation_count: 1`,
  `model_selection_frozen_before_holdout: true`, `no_holdout_tuning: true`,
  `no_second_evaluation: true`). Die Kalibrierung (`isotonic_linear`, 365 Tage) und alle
  Schwellen wurden nur auf der Kalibrierregion `2022-12-31T21:00:00Z` bis exklusiv
  `2023-12-31T21:00:00Z` (525.600 Zeilen) gefittet und unverändert auf den Holdout angewendet.
  Die Schwellen in `live_models.json` und `onset-holdout.json` sind identisch; der Test
  `tests/substorm-onset.test.ts` prüft das. Gesamtmetriken bei TSS-optimaler Schwelle:

  | Modell | H | Schwelle (TSS-optimal) | TSS | HSS | PR-AUC | Brier | ECE | max. Abw. | Tail-Abw. (p≥0,3) | Fehlalarme/Tag |
  |---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
  | LightGBM | 15 min | 0,046923 | 0,529 | 0,152 | 0,216 | 0,0436 | 0,15 % | 1,15 % | 1,15 % | 399,87 |
  | LightGBM | 30 min | 0,085624 | 0,538 | 0,259 | 0,378 | 0,0721 | 0,21 % | 3,68 % | 3,68 % | 365,53 |
  | LightGBM | 60 min | 0,147593 | 0,535 | 0,350 | 0,542 | 0,1036 | 0,76 % | 3,46 % | 3,46 % | 360,22 |
  | XGBoost | 15 min | 0,040755 | 0,522 | 0,137 | 0,216 | 0,0436 | 0,10 % | 1,11 % | 1,02 % | 450,04 |
  | XGBoost | 30 min | 0,082407 | 0,537 | 0,247 | 0,378 | 0,0721 | 0,22 % | 3,85 % | 3,85 % | 393,60 |
  | XGBoost | 60 min | 0,141125 | 0,535 | 0,354 | 0,542 | 0,1035 | 0,63 % | 1,82 % | 1,82 % | 353,54 |

  PR-AUC ist die step-wise Average Precision. ECE, max. Abw. und Tail-Abw. beziehen sich auf 10
  gleich breite Wahrscheinlichkeits-Bins (leere Bins zählen mit Gewicht 0): ECE =
  Σ (Fälle im Bin / n) · |vorhergesagte − beobachtete Häufigkeit|, max. Abw. = größter
  Bin-Abstand, Tail-Abw. = größter Bin-Abstand in Bins mit unterer Grenze ≥ 0,3. Die
  TSS-optimale Schwelle ist sehr niedrig und erzeugt 353–450 Fehlalarme pro Tag.
  Betriebspunkte mit 1-%- und 5-%-Alarmbudget (Schwelle aus der Kalibrierregion, unverändert
  auf den Holdout angewendet; Alarm = p ≥ Schwelle):

  | Modell | H | 1-%-Schwelle | TSS | Precision | Recall | Fehlalarme/Tag | 5-%-Schwelle | TSS | Precision | Recall | Fehlalarme/Tag |
  |---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
  | LightGBM | 15 min | 0,319017 | 0,083 | 33,7 % | 9,2 % | 13,37 | 0,182656 | 0,289 | 25,0 % | 34,5 % | 76,03 |
  | LightGBM | 30 min | 0,556673 | 0,073 | 58,9 % | 7,9 % | 7,79 | 0,313815 | 0,283 | 44,0 % | 32,8 % | 58,76 |
  | LightGBM | 60 min | 0,763542 | 0,063 | 79,8 % | 6,6 % | 4,07 | 0,508236 | 0,255 | 65,3 % | 28,6 % | 36,89 |
  | XGBoost | 15 min | 0,323624 | 0,086 | 34,4 % | 9,6 % | 13,45 | 0,179890 | 0,289 | 24,9 % | 34,5 % | 76,81 |
  | XGBoost | 30 min | 0,557799 | 0,076 | 58,3 % | 8,2 % | 8,24 | 0,328313 | 0,285 | 44,0 % | 33,0 % | 59,07 |
  | XGBoost | 60 min | 0,749456 | 0,069 | 79,1 % | 7,3 % | 4,68 | 0,510238 | 0,258 | 65,2 % | 29,0 % | 37,57 |

  Es ist kein operativer Betriebspunkt festgelegt. Die vollständigen Kennzahlen einschließlich
  der Reliabilitäts-Bins (10 Bins je Modell und Horizont) und Kalibrier-Positivraten stehen in
  `public/data/onset-holdout.json`. Anzeige: Kurzzeile (TSS-, Brier- und ECE-Bereich) und
  Holdout-Tabelle in den Details der Kachel; Gesamtmetriken, Betriebspunkte und
  Kalibriererläuterung im Tab „Prüfung“ (`OnsetCard.tsx`, `ValidationTab.tsx`,
  `substorm-onset-holdout.ts`). Die Werte wurden für diese App nicht neu berechnet.
- **Anzeige und Datenalter:** Unter 50 % Rohabdeckung im 120-Minuten-Fenster oder unter 50 %
  gültigen IMF-/Plasma-Minuten erscheint keine Wahrscheinlichkeit. Zusätzlich prüft die Kachel
  das Datenalter: Liegt die jüngste aktive SWPC-Beobachtung mehr als 15 Minuten vor der
  Abruf-/Anzeigezeit (im Browser alle 30 s geprüft, `nowMs` im Status-Builder), lautet der
  Status `stale` mit „Keine Aussage – SWPC-Daten veraltet“, Datenalter-Chip und ohne
  Wahrscheinlichkeiten oder Qualitätswerte. Die Grenze entspricht `max_data_age_minutes = 15`
  des Python-Live-Pfads; genau 15 Minuten gelten noch als frisch, ab 15 Minuten und 1 ms nicht
  mehr. Modell-Lade- und -fehlerzustände haben Vorrang.
- **Verlauf: Archiv und Rückblick (Anzeige, keine neue Eichung):** Die Verlaufskachel
  („Onset-Wahrscheinlichkeiten · Verlauf“) zeigt standardmäßig das Archiv der tatsächlich
  ausgegebenen Prognosen: `.github/workflows/onset-check.yml` berechnet die Kachel etwa alle 15
  Minuten (GitHub-Cron, `*/15 * * * *`, Verzögerungen möglich) und hängt eine kompakte Ausgabe
  an `onset_history.json` auf dem getrennten Branch `onset-log` an (ca. 32 Tage Aufbewahrung,
  Deduplizierung je Ausgabeminute, erster gültiger Stand bleibt, nicht-ok wird durch ok
  ersetzt, Größendeckel 4.200 Datensätze). Die App liest die öffentliche Datei
  standardmäßig von
  `https://raw.githubusercontent.com/kai1973i/substorm-aurora-forecast/onset-log/onset_history.json`
  (`NEXT_PUBLIC_ONSET_ARCHIVE_URL` überschreibt sie für Vorschauen). Ein Datensatz enthält nur
  abgeleitete Werte: Ausgabezeit, Status, aktive Quelle, Datenalter, Qualitätsgates, sechs
  kalibrierte Wahrscheinlichkeiten und fünf kompakte Eingabewerte – keine SuperMAG-Daten und
  keine SWPC-Rohdaten. Lücken durch verpasste oder fehlgeschlagene Läufe bleiben Brüche
  (> 45 min trennen Linien; keine Interpolation).

  Alternativ rechnet der Rückblick die letzten 6/12/24 h (24 h = 97 Punkte im
  15-Minuten-Raster) rückblickend aus den aktuellen SWPC-Rohdaten der aktiven Quelle: kausaler
  L1-Shift, 64 Features je Ausgabezeit, dieselben eingefrorenen Modelle und Kalibratoren sowie
  dieselben Mindestgrenzen wie die Kachel (≥ 50 % Rohabdeckung, ≥ 50 % gültige
  IMF-/Plasma-Minuten, Randlücke ≤ 15 min). Der letzte Punkt entspricht der aktuellen Kachel
  (`tests/substorm-onset.test.ts`). SWPC liefert etwa 24 h, daher fehlen am Anfang meist die
  ersten ~2 h (120-Minuten-Vorgeschichte). Das Archiv bleibt bei Datenalter > 15 min mit
  Warnhinweis sichtbar, der Rückblick bleibt dann ausgeblendet. Das Diagramm bietet
  Horizont-/Modellfilter, Schwellenlinien (vorläufiges 5-%-Alarmbudget), Quellenband,
  AL-Onset-Marker, Touch-/Tastaturabfrage und Wertetabelle; die Rückblicksberechnung läuft in
  einem Web Worker (`src/workers/onset-history.worker.ts`) mit Main-Thread-Fallback. Keine neue
  Holdout- oder Kalibrierauswertung.
- **Rückblickende AL-Prüfung (rollierend, keine neue Holdout-Auswertung):** Der Workflow
  (`onset-check.yml`, täglich 05:47 UTC) wertet das Archiv gegen AL-Onsets aus OMNI 1-min aus
  (`scripts/evaluate-onset-log.mts`, NASA CDAWeb HAPI, Cache). Die Onsets werden mit denselben
  Newell-&-Gjerloev-(2011)-Kriterien wie beim Training bestimmt (Abfall > 15/30/45 nT in
  1/2/3 min, mittlere Abnahme > 100 nT in den folgenden 26 min, 30 min Sperrzeit); die Labels
  stammen aus öffentlichem OMNI, nicht aus SuperMAG. Für Horizont H ist ein Label y = 1, wenn
  ein AL-Onset in [Ausgabezeit, Ausgabezeit + H) liegt; auswertbar ist eine Ausgabe nur, wenn
  AL-Daten [Ausgabezeit, Ausgabezeit + H + 30 min] ohne Lücke > 10 min abdecken. Erdezeit ist
  die kausale L1-Verschiebung der Kachel; OMNI ist auf die Magnetopause verschoben, die
  Zuordnung kann um wenige Minuten abweichen. OMNI ist verzögert; der Status ist `no_archive`,
  `no_omni_coverage`, `too_few_samples` (mindestens 24 Ausgaben je Horizont für Kennzahlen),
  `omni_unavailable` oder `ok`. Die App liest nur die kompakte Datei
  `public/data/onset-verification.json`; bis zur ersten auswertbaren Abdeckung enthält sie den
  Platzhalter `no_archive` und zeigt keine Trefferzahlen. Kennzahlen je Modell/Horizont und
  Fenster (7 Tage, 30 Tage, gesamt): n, Positivrate, Brier, ECE, Alarmrate, Trefferquote
  (Anteil bestätigter Onsets mit p ≥ 5-%-Schwelle), Präzision und Fehlalarmanteil an Alarmen.
- **Monitoring (rollierend):** Die zugeklappten Details der Verlaufskachel prüfen
  Archivabdeckung (24 h/7 d/30 d, Statuszählungen, Quellenwechsel, mittleres Datenalter),
  Revisionen (archivierte Wahrscheinlichkeiten gegen den Rückblick an der nächsten
  Rasterzeit ±8 min, mittlere und maximale Abweichung in Prozentpunkten), ob die aktuellen
  rohen Modell-Margins innerhalb der eingefrorenen Kalibrierstützstellen liegen, die
  Plausibilität der aktuellen Eingaben (Bt, Bz, vx, Dichte), die Aktivitäts-Terzile aus
  `live_models.json` und den Status der AL-Prüfung. Eine vollständige Eingabe-Drift-Analyse ist
  nicht möglich, weil der App Trainings-Quantile je Feature fehlen; die Genauigkeit selbst
  liefert nur die AL-Prüfung. Tests: `tests/substorm-onset-archive.test.ts`.
- **Quellen und SuperMAG:** Die Live-Eingaben kommen aus NOAA-SWPC-RTSW-1-Minuten-Rohdaten
  der aktiven Quelle (SOLAR-1 primär, ACE nur Backup; DSCOVR/IMAP nie, Quellen nie gemischt).
  Die Gewichte wurden mit SuperMAG-Onsetlisten trainiert; die SuperMAG-Nutzungsregeln sind zu
  beachten (siehe `public/models/substorm-onset/README.md`). SuperMAG liefert keine
  Echtzeitdaten und wird zur Laufzeit nicht abgefragt. Weder das Archiv (`onset-log`) noch die
  Prüfdatei (`public/data/onset-verification.json`) enthalten SuperMAG-Daten oder
  SWPC-Rohdaten; die AL-Onsets der rollierenden Prüfung stammen aus OMNI 1-min.
