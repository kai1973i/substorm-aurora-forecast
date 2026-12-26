/**
 * Privacy notice for the app (GDPR / DSGVO). Content only; the tab panel wrapper lives in
 * page.tsx. Keep this in sync with the network requests and localStorage keys in
 * useLocalConditions.ts, OutdoorControls.tsx, alert-settings.ts, live.ts, magnetometer.ts,
 * ground-substorm.ts, OnsetLiveSection.tsx and PlaceSearch.tsx.
 */
export default function PrivacyNotice() {
  return (
    <div className="grid privacy-grid">
      <div className="alert privacy-intro">
        <strong>Kurz gesagt:</strong> Die App hat keinen eigenen Server, keine Anmeldung, keine
        Cookies und kein Tracking. Einstellungen und Orte bleiben in Ihrem Browser. Für Wetter
        und Live-Messwerte lädt Ihr Browser öffentliche Daten direkt bei den unten genannten
        Anbietern. Dabei werden technisch immer Ihre IP-Adresse und bei Open-Meteo die
        Koordinaten des gewählten Orts übertragen.
      </div>

      <div className="two-col">
        <div className="card">
          <h3>Verantwortlicher</h3>
          <p>
            Verantwortlich für diese Anwendung ist der Betreiber des öffentlichen
            GitHub-Projekts{" "}
            <a
              href="https://github.com/kai1973i/substorm-aurora-forecast"
              target="_blank"
              rel="noreferrer"
            >
              kai1973i/substorm-aurora-forecast
            </a>{" "}
            (GitHub-Konto <code>kai1973i</code>). Die App ist eine Forschungs- und
            Demonstrationsanwendung.
          </p>
          <p>
            Kontakt in Datenschutzfragen:{" "}
            <a
              href="https://github.com/kai1973i/substorm-aurora-forecast/issues"
              target="_blank"
              rel="noreferrer"
            >
              GitHub-Issue im Repository
            </a>
            . Issues sind öffentlich; bitte schreiben Sie dort keine persönlichen Daten.
          </p>
        </div>

        <div className="card">
          <h3>Keine Konten, kein Tracking</h3>
          <ul className="tight">
            <li>Keine Anmeldung, keine Benutzerprofile, keine Werbung und keine Analysewerkzeuge.</li>
            <li>
              Die App setzt keine Cookies, kein <code>sessionStorage</code>, kein IndexedDB und
              keinen Service Worker für Caching oder Offline-Nutzung.
            </li>
            <li>
              Keine Social-Media-Plugins, keine externen Schriftarten, keine Zählpixel und keine
              Weitergabe an den Betreiber.
            </li>
            <li>
              Kein Zugriff auf Kamera, Mikrofon oder Kontakte und keine Push-Nachrichten. Der
              Beobachtungsalarm und die Bz-Vorwarnung erzeugen Ton und Vibration nur lokal im
              geöffneten Tab; die Bz-Vorwarnung nutzt dieselben SWPC-Werte wie der Schnellstatus
              und wird nur im Browser ausgewertet. Ein optionaler Systemhinweis wird nur nach
              Browser-Freigabe und nur bei eingeschaltetem Schalter lokal angezeigt; dafür
              registriert die App einen kleinen Service Worker nur zur Anzeige. Es werden keine
              Daten an einen Push-Dienst gesendet.
            </li>
          </ul>
        </div>
      </div>

      <div className="card">
        <h3>Was nur auf Ihrem Gerät gespeichert wird</h3>
        <p>
          Die App speichert drei Einträge im <code>localStorage</code> Ihres Browsers. Die
          Einträge bleiben auf dem Gerät und werden nicht an den Betreiber gesendet. Gespeicherte
          Koordinaten sendet die App nur an Open-Meteo, um Wetterwerte zu laden.
        </p>
        <p className="muted privacy-table-hint">Tabelle seitlich wischen, um alle Spalten zu sehen.</p>
        <div className="table-scroll">
          <table className="privacy-table">
            <thead>
              <tr>
                <th>Schlüssel</th>
                <th>Inhalt</th>
                <th>Zweck</th>
                <th>Dauer</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <code>substorm-places-v1</code>
                </td>
                <td>
                  Bis zu 5 gespeicherte Orte (Name, Kennung, Koordinaten mit 4
                  Nachkommastellen), aktiver Ort und zuletzt gültige Koordinaten. Auch die
                  zuletzt eingegebenen Koordinaten werden gespeichert, ohne dass Sie einen Ort
                  speichern.
                </td>
                <td>Ortsverwaltung, Schnellwechsel, lokale Sichtbarkeit und Schnellstatus</td>
                <td>Bis Sie die Browserdaten löschen; einzelne Orte können Sie vorher entfernen</td>
              </tr>
              <tr>
                <td>
                  <code>substorm-alert-v1</code>
                </td>
                <td>
                  Beobachtungsalarm (an/aus), Bz-Vorwarnung (an/aus), Systemhinweis (an/aus) und
                  die gewählte Wahrscheinlichkeitsschwelle (0,2–0,6). Der ausgelöste Zustand und
                  der Zeitpunkt der letzten Auslösung werden nicht gespeichert.
                </td>
                <td>
                  Warn-Einstellungen beim nächsten Öffnen wiederherstellen; den Systemhinweis
                  nur, wenn der Browser ihn weiterhin erlaubt
                </td>
                <td>Bis Sie die Browserdaten löschen</td>
              </tr>
              <tr>
                <td>
                  <code>substorm-outdoor-v1</code>
                </td>
                <td>
                  Nachtmodus (an/aus), Dimmung (0–80 %) und Ein-/Ausblendzustand der
                  Outdoor-Leiste (eingeblendet/ausgeblendet)
                </td>
                <td>
                  Anzeige für dunkle Umgebung und Leiste; die Einstellungen werden beim nächsten
                  Öffnen vor dem ersten Bild angewendet
                </td>
                <td>Bis Sie die Browserdaten löschen</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="muted">
          Die Einträge stehen im Klartext. Im privaten Modus löscht der Browser sie je nach
          Einstellung beim Schließen. Gespeicherte Orte entfernen Sie in der App einzeln; alle
          Einträge löschen Sie über die Website-Daten-Einstellungen Ihres Browsers.
        </p>
      </div>

      <div className="card">
        <h3>Standort, Kompass und Gerätefunktionen</h3>
        <ul className="tight">
          <li>
            <strong>Standort:</strong> Nur wenn Sie „Meinen Standort verwenden“ anklicken, fragt
            der Browser nach Ihrer Freigabe. Die App rundet die Koordinaten auf drei
            Nachkommastellen (etwa 100 m), speichert sie lokal als aktuelle Koordinaten und sendet
            sie an Open-Meteo. Die Freigabe können Sie in den Browser-Einstellungen widerrufen;
            bereits gespeicherte Koordinaten bleiben bis zur Änderung oder Löschung.
          </li>
          <li>
            <strong>Kompass:</strong> Der Kompass startet nur per Knopfdruck; auf Apple-Geräten
            fragt der Browser zusätzlich nach der Bewegungs-Freigabe. Die Messwerte werden nur im
            Browser verarbeitet, nicht gespeichert und nicht übertragen. „Kompass aus“ oder das
            Verlassen der Seite beendet die Nutzung.
          </li>
          <li>
            <strong>Beobachtungsalarm und Bz-Vorwarnung:</strong> Beide Funktionen werden nur per
            Knopfdruck eingeschaltet. Die Bz-Vorwarnung ist unabhängig vom Beobachtungsalarm und
            wertet die aktuellen Bz- und Sonnenwindwerte (NOAA SWPC) nur im Browser aus. Ton (Web
            Audio) und Vibration werden lokal erzeugt. Der optionale Systemhinweis wird
            erst nach ausdrücklicher Browser-Freigabe per Knopfdruck aktiviert und nur lokal auf
            dem Gerät angezeigt. Dafür registriert die App nur bei Bedarf den Service Worker{" "}
            <code>sw.js</code> (Scope der App). Er zeigt lokale Hinweise an und holt den Tab bei
            einem Klick in den Vordergrund; er cached keine Seiten, speichert nichts und nutzt
            keinen Push-Dienst. Die Schalter für Beobachtungsalarm, Bz-Vorwarnung und
            Systemhinweis werden lokal im Browser gespeichert; der ausgelöste Zustand und der
            Zeitpunkt der letzten Auslösung enden beim Neuladen oder Schließen der Seite. Nach
            dem Neuladen gibt der Browser Ton erst nach der ersten Berührung frei. Der
            Systemhinweis wird nur wieder eingeschaltet, wenn der Browser ihn weiterhin erlaubt.
          </li>
          <li>
            <strong>Bildschirm wach halten:</strong> Nutzt die Wake-Lock-Funktion des Browsers.
            Die Einstellung gilt nur für die geöffnete Seite, wird nicht gespeichert und nicht
            übertragen.
          </li>
          <li>
            <strong>Ortssuche:</strong> Die Ortsliste ist als JSON in der App enthalten und wird
            beim ersten Suchen von der eigenen Seite geladen. Suchbegriffe werden nur im Browser
            ausgewertet und nicht an GeoNames oder andere Anbieter gesendet. Erst die Auswahl
            setzt die Koordinaten; diese werden lokal gespeichert und an Open-Meteo gesendet.
          </li>
          <li>
            <strong>Berechnungen:</strong> Modelle, Verlauf und Himmelsrichtung rechnet Ihr
            Browser selbst (auch im Web Worker). Ergebnisse bleiben auf dem Gerät.
          </li>
          <li>
            <strong>Update-Hinweis:</strong> Nur die installierte App prüft beim Start, beim
            Zurückkehren in den Vordergrund und danach alle 15 Minuten die statische Datei{" "}
            <code>version.json</code> der eigenen Seite (GitHub Pages). Dabei werden nur die
            üblichen Verbindungsdaten übertragen; es gibt keine Abfrage bei einem weiteren
            Dienst und keine Speicherung.
          </li>
        </ul>
      </div>

      <div className="card">
        <h3>Externe Datenabrufe</h3>
        <p>
          Alle Anfragen gehen direkt von Ihrem Browser an den jeweiligen Anbieter. Der Betreiber
          der App hat keinen eigenen Server und erhält keine Kopie. Die Anbieter verarbeiten die
          Verbindungsdaten in eigener Verantwortung; Einzelheiten stehen in den verlinkten
          Datenschutzerklärungen.
        </p>
        <p className="muted privacy-table-hint">Tabelle seitlich wischen, um alle Spalten zu sehen.</p>
        <div className="table-scroll">
          <table className="privacy-table">
            <thead>
              <tr>
                <th>Anbieter</th>
                <th>Wann die App anfragt</th>
                <th>Übertragen wird</th>
                <th>Sitz und Datenschutz</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <strong>GitHub Pages</strong>
                  <br />
                  GitHub, Inc.
                  <br />
                  <code>kai1973i.github.io</code>
                </td>
                <td>
                  Beim Aufruf der Seite und jeder weiteren Datei (Skripte, Modelle, Ortsliste,
                  Beispieldaten)
                </td>
                <td>
                  IP-Adresse, Zeitpunkt, angeforderte Datei, Browser- und Systemangaben, ggf.
                  Herkunftsseite. Laut GitHub wird die IP-Adresse jedes Besuchers zu
                  Sicherheitszwecken protokolliert und gespeichert, auch ohne GitHub-Anmeldung.
                </td>
                <td>
                  USA
                  <br />
                  <a
                    href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement"
                    target="_blank"
                    rel="noreferrer"
                  >
                    GitHub Privacy Statement
                  </a>
                  <br />
                  <a
                    href="https://docs.github.com/en/pages/getting-started-with-github-pages/about-github-pages#data-collection"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Datenerhebung (GitHub Docs)
                  </a>
                </td>
              </tr>
              <tr>
                <td>
                  <strong>GitHub Raw-Inhalte</strong>
                  <br />
                  GitHub, Inc.
                  <br />
                  <code>raw.githubusercontent.com</code>
                </td>
                <td>
                  Nur wenn Sie in „Daten &amp; Modelle“ die Details „Zweites Modell (Phase 4)“
                  öffnen; danach bei jeder Aktualisierung (ca. alle 5 Minuten), solange die
                  Details offen sind
                </td>
                <td>
                  Öffentliches Prognosearchiv (nur Modellwerte); Verbindungsdaten wie IP-Adresse,
                  Zeit und Browserangaben
                </td>
                <td>
                  USA
                  <br />
                  <a
                    href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement"
                    target="_blank"
                    rel="noreferrer"
                  >
                    GitHub Privacy Statement
                  </a>
                </td>
              </tr>
              <tr>
                <td>
                  <strong>NOAA SWPC</strong>
                  <br />
                  National Weather Service
                  <br />
                  <code>services.swpc.noaa.gov</code>
                </td>
                <td>
                  Beim Öffnen der App und danach alle 5 Minuten, solange der Browser-Tab sichtbar
                  ist (auch wenn ein anderer Haupt-Tab gewählt ist)
                </td>
                <td>
                  Zwei öffentliche Solarwind-Dateien; technisch: IP-Adresse, Zeit und
                  Browserangaben. Keine Standortdaten aus der App.
                </td>
                <td>
                  USA
                  <br />
                  <a
                    href="https://www.weather.gov/privacy"
                    target="_blank"
                    rel="noreferrer"
                  >
                    NWS Privacy Policy
                  </a>
                </td>
              </tr>
              <tr>
                <td>
                  <strong>Open-Meteo</strong>
                  <br />
                  OpenMeteo GmbH
                  <br />
                  <code>api.open-meteo.com</code>
                </td>
                <td>
                  Beim Öffnen der App und bei jeder gültigen Änderung der Koordinaten (Eingabe,
                  Ortsauswahl, gespeicherter Ort oder Standortfreigabe)
                </td>
                <td>
                  Koordinaten des Orts (Standard 60,17° N / 24,94° O, gespeicherter, eingegebener
                  oder per Standortfreigabe ermittelter Ort), dazu IP-Adresse und Browserangaben.
                  Laut Open-Meteo können Koordinaten in Server-Logs stehen; die Logdateien werden
                  nach 90 Tagen gelöscht.
                </td>
                <td>
                  Schweiz
                  <br />
                  <a
                    href="https://open-meteo.com/en/terms#privacy"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open-Meteo Privacy
                  </a>
                </td>
              </tr>
              <tr>
                <td>
                  <strong>FMI Open Data</strong>
                  <br />
                  Finnish Meteorological Institute
                  <br />
                  <code>opendata.fmi.fi</code>
                </td>
                <td>
                  Nur im Tab „Live-Magnetometer“; beim Öffnen und danach alle 2 Minuten, solange
                  der Tab angezeigt wird
                </td>
                <td>
                  Messwerte fester Stationen in Nordeuropa und Zeitraum; technisch: IP-Adresse,
                  Zeit und Browserangaben. Keine Nutzerkoordinaten.
                </td>
                <td>
                  Finnland (EU)
                  <br />
                  <a
                    href="https://en.ilmatieteenlaitos.fi/data-protection"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Data protection (FMI)
                  </a>
                </td>
              </tr>
              <tr>
                <td>
                  <strong>USGS Geomagnetism</strong>
                  <br />
                  U.S. Geological Survey
                  <br />
                  <code>geomag.usgs.gov</code>
                </td>
                <td>
                  Nur im Tab „Live-Magnetometer“; beim Öffnen und danach alle 2 Minuten, solange
                  der Tab angezeigt wird
                </td>
                <td>
                  Messwerte fester Stationen in Alaska und Zeitraum; technisch: IP-Adresse, Zeit
                  und Browserangaben. Keine Nutzerkoordinaten.
                </td>
                <td>
                  USA
                  <br />
                  <a href="https://www.usgs.gov/privacy" target="_blank" rel="noreferrer">
                    USGS Privacy Policy
                  </a>
                </td>
              </tr>
              <tr>
                <td>
                  <strong>INTERMAGNET über BGS</strong>
                  <br />
                  British Geological Survey
                  <br />
                  <code>imag-data.bgs.ac.uk</code>
                </td>
                <td>
                  Nur im Tab „Live-Magnetometer“ (Breitengrad-Ring und Stationen in
                  Nordeuropa/Svalbard); beim Öffnen und danach alle 2 Minuten, solange der Tab
                  angezeigt wird
                </td>
                <td>
                  Messwerte fester Stationen und Zeitraum; technisch: IP-Adresse, Zeit und
                  Browserangaben. Keine Nutzerkoordinaten.
                </td>
                <td>
                  Vereinigtes Königreich
                  <br />
                  <a
                    href="https://www.bgs.ac.uk/legal-and-policy/privacy"
                    target="_blank"
                    rel="noreferrer"
                  >
                    BGS Privacy Policy
                  </a>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="muted">
          Die übrigen in „Quellen“ genannten Institutionen (z. B. NASA OMNI, GFZ, WDC Kyoto,
          SuperMAG, UK Polar Data Centre) werden beim Öffnen der App nicht kontaktiert. Ihre
          Daten stammen aus vorab gespeicherten Dateien oder aus den geplanten GitHub-Actions-
          Läufen, die nur öffentliche Messdaten und Modellwerte verarbeiten. Externe Links (z. B.
          DOI, GeoNames, Behörden) öffnen eine andere Seite erst nach Ihrem Klick; dort gelten
          die Datenschutzbestimmungen des jeweiligen Anbieters.
        </p>
      </div>

      <div className="card">
        <h3>Rechtsgrundlagen</h3>
        <ul className="tight">
          <li>
            <strong>Seite und Live-Abrufe (Art. 6 Abs. 1 lit. f DSGVO):</strong> Berechtigtes
            Interesse am sicheren und funktionsfähigen Betrieb der Forschungs- und
            Demonstrationsanwendung. Es werden nur technisch nötige Verbindungsdaten verarbeitet;
            kein Tracking.
          </li>
          <li>
            <strong>
              Ortsbezogene Funktionen (Art. 6 Abs. 1 lit. b DSGVO, hilfsweise lit. f):
            </strong>{" "}
            Wetter, lokale Sichtbarkeit, Fotografie-Fenster, Schnellstatus und gespeicherte Orte,
            soweit Sie diese Funktionen nutzen.
          </li>
          <li>
            <strong>Standortabfrage und Kompass (Art. 6 Abs. 1 lit. a DSGVO, § 25 Abs. 1 TDDDG):</strong>{" "}
            nur nach Klick und Browser-Freigabe. Die Einwilligung können Sie jederzeit widerrufen.
          </li>
          <li>
            <strong>Lokale Speicherung (§ 25 Abs. 2 Nr. 2 TDDDG):</strong> Nachtmodus, Dimmung,
            Ein-/Ausblendzustand der Outdoor-Leiste, Warn-Einstellungen (Alarm, Vorwarnung,
            Systemhinweis, Schwelle), Orte und letzte Koordinaten sind für den von Ihnen
            gewünschten Dienst unbedingt erforderlich. Deshalb gibt es kein Einwilligungsbanner.
            Rechtsgrundlage der Verarbeitung ist Art. 6 Abs. 1 lit. b bzw. lit. f DSGVO.
          </li>
          <li>
            <strong>Drittländer:</strong> Daten gehen an Anbieter in den USA (GitHub, NOAA, USGS),
            in die Schweiz (Open-Meteo) und ins Vereinigte Königreich (BGS). Für die Schweiz und
            das Vereinigte Königreich bestehen Angemessenheitsbeschlüsse der EU-Kommission.
            GitHub ist nach dem EU-US Data Privacy Framework zertifiziert und nennt ergänzend
            Standardvertragsklauseln. NOAA und USGS sind US-Bundesbehörden; für sie gelten die
            US-Datenschutzregeln. Die weiteren Einzelheiten und Aufbewahrungsfristen stehen in
            den verlinkten Datenschutzerklärungen der Anbieter.
          </li>
          <li>
            Keine besonderen Kategorien personenbezogener Daten (Art. 9 DSGVO), keine
            automatisierte Einzelentscheidung und kein Profiling (Art. 22 DSGVO). Die Vorhersagen
            sind Wetter- und Weltraumwetter-Informationen, keine Entscheidungen über Sie.
          </li>
        </ul>
      </div>

      <div className="two-col">
        <div className="card">
          <h3>Speicherdauer und Löschung</h3>
          <ul className="tight">
            <li>
              <strong>Im Browser:</strong> bis Sie die Einträge löschen. Es gibt keine
              automatische Ablauffrist.
            </li>
            <li>
              <strong>Im Arbeitsspeicher:</strong> Ausgelöster Warnzustand, Wachhalten und
              geladene Daten enden mit dem Schließen oder Neuladen der Seite.
            </li>
            <li>
              <strong>Bei den Anbietern:</strong> Die Fristen richten sich nach deren
              Datenschutzerklärungen. Open-Meteo löscht die Logdateien des kostenlosen
              API-Dienstes nach 90 Tagen; GitHub protokolliert IP-Adressen von Pages-Besuchern
              zu Sicherheitszwecken.
            </li>
          </ul>
        </div>

        <div className="card">
          <h3>Ihre Rechte</h3>
          <ul className="tight">
            <li>
              Auskunft (Art. 15), Berichtigung (Art. 16), Löschung (Art. 17), Einschränkung
              (Art. 18), Datenübertragbarkeit (Art. 20) und Widerspruch gegen die Verarbeitung
              auf Grundlage berechtigter Interessen (Art. 21 DSGVO).
            </li>
            <li>
              Eine erteilte Einwilligung (Standort, Kompass) können Sie jederzeit mit Wirkung für
              die Zukunft widerrufen: Standort über die Browser-Einstellungen, Kompass über
              „Kompass aus“ oder die Browser-Einstellungen.
            </li>
            <li>
              Beschwerde bei einer Datenschutz-Aufsichtsbehörde (Art. 77 DSGVO), zum Beispiel an
              Ihrem Wohn- oder Arbeitsort in der EU.
            </li>
          </ul>
          <p className="muted">
            Der Betreiber speichert selbst keine Daten auf einem Server. Gespeicherte Orte können
            Sie direkt in der App löschen. Alle übrigen Einträge im lokalen Speicher
            (Einstellungen und zuletzt gültige Koordinaten) löschen Sie über die
            Website-Daten-Einstellungen Ihres Browsers. Für Daten, die bei den genannten Anbietern
            anfallen, können Sie sich an diese oder an eine Aufsichtsbehörde wenden.
          </p>
        </div>
      </div>

      <p className="muted privacy-stand">
        Stand: 26.12.2026. Diese Hinweise beschreiben die aktuelle Version der App. Sie können
        die Seite ohne Standortfreigabe mit dem Standardort Helsinki oder einem selbst gewählten
        Ort nutzen; blockieren Sie
        Speicherung oder Live-Abrufe im Browser, fehlen die entsprechenden Komfort- oder
        Live-Funktionen.
      </p>
    </div>
  );
}
