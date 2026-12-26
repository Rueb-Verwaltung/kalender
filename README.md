# Rüb Kalender

Kalender mit integrierten Aufgaben (einmalig und wiederkehrend) als PWA. Läuft ohne Build-Schritt auf GitHub Pages.

- **Daten:** OneDrive `Kalender App/kalender-daten.json` (Zugriff über Microsoft Graph). Das Repo enthält keine Daten.
- **Export:** nach jeder Änderung `Kalender App/Export/Kalender aktuell.ics` (lesbar in Outlook, Google und Apple) und `Aufgaben aktuell.xlsx` (Excel). Beim ersten Öffnen im Monat zusätzlich eine Archivkopie unter `Export/Archiv/JJJJ-MM …`.
- **Import:** eine Outlook-Aufgabenliste (.xlsx) oder der eigene Excel-Export. Doppelte Einträge werden übersprungen.
- **Eigenständiges Modul:** kein gemeinsamer Code mit Real Cash oder Scan-Eingang.
- **Abhängigkeit:** JSZip (MIT-Lizenz, siehe `lib/`).
- **Cockpit:** Schreibt täglich beim ersten Öffnen und nach jeder Änderung `Rüb Cockpit/kalender.json` (Überfälliges und die nächsten 14 Tage) für die Tagesansicht der Startseite.

## Datenerhalt ab Go-Live

Code-Änderungen dürfen Inhalte (Aufgaben, Termine, Listen, Status) nie verändern oder verlieren. Berechnungen und Anzeige dürfen jederzeit korrigiert werden, weil abgeleitete Werte nicht gespeichert werden.

1. **Nur ergänzen:** Felder werden hinzugefügt, nie umbenannt oder gelöscht. Beim Bearbeiten werden Einträge mit `Object.assign` geändert, nicht neu aufgebaut, damit unbekannte Felder erhalten bleiben.
2. **Datenformat:** `DATENFORMAT` in `speicher.js` zählt nur hoch, wenn sich der Aufbau ändert. Findet eine ältere App eine neuere Datei, speichert sie nicht und bittet um Neuladen.
3. **Tagessicherung:** Vor dem ersten Speichern einer Sitzung wird der bisherige Stand nach `<Datenordner>/Sicherung/<Name>-JJJJ-MM-TT.json` kopiert (Real Cash: neben die Datendatei).
4. **Test vor jedem Push:** `tests/datenerhalt-test.js` im Repo der Startseite (Kalender und Familie: Zusatzfelder bleiben, Sicherung entsteht, neuere Datei wird nicht überschrieben).

## Kalender übernehmen (C189)

**Mehr → Import → „Kalender übernehmen“** liest einmalig Kalender aus Google (.zip oder .ics), iCloud und Outlook (.ics) sowie Geburtstage aus Kontakten (.vcf). Alles läuft auf dem Gerät (`import-ics.js`); gespeichert wird erst nach der Vorschau.

- **Zuordnung:** je Kalender eine Person, ein Kind, Familie, Geburtstage oder „Nicht übernehmen“. Geburtstage (Titel mit „Geburtstag“, ganztägig oder jährlich) kommen immer in den Kalender „Geburtstage“. Feiern und Essen bleiben bei der Person.
- **Je Kind ein Kalender:** Mehr → „Kalender der Kinder“. Namen und Farben stehen nur in den Daten (`kinder: [{ name, farbe }]`). An die Startseite geht der Termin als „Name: Titel“ mit Person „Kinder“.
- **Doppelte:** feste Id aus der UID, dazu Abgleich über Titel, Tag und Uhrzeit. Steht ein Termin bei Peter und bei Jana, wird er zu „Peter & Jana“.
- **Wiederholungen:** neue Zusatzfelder `rhythmus.bis` (Ende) und `rhythmus.ohne` (ausgefallene Tage). Muster, die die App nicht kennt (z. B. jeder 2. Dienstag im Monat), werden zu Einzelterminen für zwei Jahre.
- **Zurücknehmen:** „Letzten Import zurücknehmen“ entfernt nur, was dieser Import angelegt hat (`importiert`).
- **Test:** `tests/kalender-import-c189-test.js` im Repo der Startseite.

## Bestehende Aufgabe ergänzen (C204)

Neuer Eintrag, Termin und das Büro (Mail, Scan, Nachhaken, Senden) können statt einer neuen eine offene Aufgabe ergänzen: Text mit Tagesdatum unten an die Notiz, auf Wunsch neues Datum, Unterlagen dazu ohne Doppel. Alles andere bleibt.

- **Übergabe:** Das Büro liest `kalender-daten.json` nur und legt eine Datei `rueb-ergaenzung` in `Kalender App/Eingang` (Aufbau im Kopf von `ergaenzen.js`). Das eigene Format sorgt dafür, dass ältere Fassungen sie liegen lassen, statt eine neue Aufgabe anzulegen.
- **Zuordnung** nur über die `id`. Das neue Feld `ergaenzt` (Kennungen an der Aufgabe) verhindert doppeltes Anwenden.
- **Rückfrage als Karte**, wenn die Aufgabe inzwischen erledigt, archiviert oder weg ist oder eine Serie weitergelaufen ist.
- `ergaenzen.js` ist in Kalender und Büro gleich, nur gemeinsam ändern. Test: `tests/aufgabe-ergaenzen-c204-test.js` im Repo der Startseite.

## Speicherort im OneDrive

Alle App-Ordner liegen unter „Rüb-Verwaltung App“ (Unterordner Startseite, Kalender, Familie, Real Cash, Büro, Büro/Steuer, KI-Gedächtnis). Der Code nennt weiter die alten Pfade (z. B. „Kalender App/…“); `/ordner.js` lenkt sie um, sobald der neue Ordner existiert. Jeder Ordner wird einzeln geprüft, angelegt oder verschoben wird nichts. Test: `tests/ordner-test.js` im Repo der Startseite.

## Abfallkalender (ab 2.7, C11)

Liegt im Kalender-Ordner eine Datei „Abfallkalender … .ics“ mit neuen Abfuhrtagen, bietet die App sie beim Öffnen einmal zur Übernahme an („Später“ = eine Woche Ruhe). Mehr → „Abfallkalender importieren (.ics)“ liest den Abfuhrkalender als iCal-Datei. Pro Abfuhrtag entsteht eine Aufgabe am Vorabend um 19:00 („Restmüll + Papier rausstellen“) für Peter & Jana, Bereich „Müll“, mit Erinnerung genau zur Uhrzeit (`erinnern: -1`, neue Auswahl „zur Uhrzeit“). Mehrere Tonnen am selben Tag ergeben eine Aufgabe. Die Id `abfall-JJJJ-MM-TT` verhindert Doppelte bei erneutem Import (z. B. Kalender fürs neue Jahr). Vergangene Termine werden übersprungen. Abhaken wie jede Aufgabe: Der Verlauf vermerkt, wer es erledigt hat, der andere bekommt eine Meldung. Zusatzfelder `quelle: "abfallkalender"` und `abfuhr` (Abfuhrtag); ältere Versionen behalten sie. Ältere Versionen lesen `erinnern: -1` als „1 Minute danach“.

## Schulferien Baden-Württemberg (C11)

Die Schulferien werden wie die Feiertage nur angezeigt: Im Monat sind Ferientage in der Kinderfarbe unterlegt, am Tag steht „Schule · Osterferien, Mo 30.03.2027 bis Sa 03.04.2027“. Auf der Startseite erscheint der Ferienbeginn als Hinweis. Die Liste ist eingebaut (Stand 16.12.2026, bis Sommer 2028) und wird einmal im Monat im Browser von openholidaysapi.org aufgefrischt (öffentliche Daten, keine Anmeldung, Ablage im Gerät unter `ka.schulferien`). Bewegliche Ferientage legt jede Schule selbst fest; sie fehlen.

## Jahresdaten erneuern

Unter **Mehr → Jahresdaten** zeigt die App, bis wann Abfallkalender und Schulferien bekannt sind. Werden sie knapp (Abfall: weniger als 45 Tage, Ferien: weniger als 9 Monate), erscheint auf der Startseite „Jahresdaten erneuern: …“.

- **Abfallkalender:** neue .ics-Datei in den Kalender-Ordner im OneDrive legen – die App bietet sie beim nächsten Öffnen an – oder „Datei einspielen“ tippen. „Quelle öffnen“ führt zur Seite der Stadt.
- **Schulferien:** lädt die App monatlich selbst; „Jetzt neu laden“ erzwingt den Abruf, „Quelle öffnen“ führt zum Kultusministerium.

Das funktioniert auch ohne KI. Zusätzlich holt eine jährliche geplante Aufgabe Ende November die neuen Daten.

## Erledigte Aufgaben im OneDrive ablegen (ab 2.8, C157)

Abgehakte Aufgaben legt die App lesbar im OneDrive ab: `<gewählter Ordner>/<Jahr>/JJJJ-MM-TT Titel/` mit `Aufgabenblatt.pdf` und allen Unterlagen im Original; ohne Unterlagen nur `JJJJ-MM-TT Titel.pdf`. Den Ort wählt man unter **Mehr → Erledigte Aufgaben ablegen** (vorher passiert nichts) oder abweichend je Aufgabe unter „Ablage nach dem Abhaken“ (dann ohne Jahresordner).

- **Zeitpunkt:** rund 10 Sekunden nach dem Abhaken, damit „Rückgängig“ greift. Ohne Netz oder bei geschlossener App beim nächsten Öffnen.
- **Unterlagen:** Eigene Kopien aus `Kalender App/Anhänge` werden verschoben. Was schon anderswo abgelegt ist, bleibt dort und wird kopiert. Bei Wiederholungen wird immer kopiert.
- **Nicht abgelegt:** Müll-Erinnerungen aus dem Abfallkalender, Termine und nur „Archiviertes“. E-Mails, die nur als Outlook-Link an der Aufgabe hängen, stehen als Link im PDF.
- **Verschobener Ordner:** wird über die OneDrive-Kennung gefunden. Ist er gelöscht, meldet die App das und legt nichts neu an.
- **Dateien:** `ablage.js` (Ablauf und neue Felder), `pdf.js` (PDF ohne Bibliothek), `ordnerbaum.js` (Baum wie im Büro). Test: `tests/aufgaben-ablage-c157-test.js` im Repo der Startseite.

## Gemeinsame Rechenregeln (C221)

`tagesdaten.js` enthält Datum, Wiederholung, Feiertage, Ferien, Personen- und Kinderfarben, Erinnerungszeit und die Übersicht (Format „rueb-cockpit“). Kalender, Startseite und Vorlesen benutzen dieselbe Datei. Regeln nur dort ändern und `?v=` hochzählen in `index.html`, in der `index.html` der Startseite und in `sprachbefehl.js` (`DIREKT`). `kalender.json` wird weiter geschrieben.

## Aufgabe lesen und bearbeiten (C206)

Tippen auf eine Aufgabe (`[data-aufgabe]`) öffnet eine Leseansicht (`aufgabeAnsicht`): Angaben, Notiz, Anleitung, Unterlagen, Kommentare. Unten „Schließen“, „Bearbeiten“ (Formular wie bisher) und „Erledigt“ bzw. „Wieder öffnen“. Öffnen und Schließen speichert nichts. Termine, neue Einträge und die Sprachbefehle „verschieben“ und „löschen“ gehen weiter direkt ins Formular. Test: `tests/aufgabe-leseansicht-c206-test.js` im Repo der Startseite.

## Unterlagen in der App ansehen (C207)

„Öffnen“ zeigt Unterlagen einer Aufgabe im Vollbild in der App (Leseansicht, Formular, Archiv), ohne Download und ohne neues Fenster. Es wird nur gelesen.

- **E-Mail (.eml):** Kopf, Text und Anlagen (`eml.js`). Der Text steht in einem abgeschotteten Rahmen: keine Skripte, nichts aus dem Internet. Anlagen öffnen sich ebenfalls in der App, „Zurück“ führt zur Mail.
- **PDF:** alle Seiten mit Zoom über pdf.js (`lib/pdfjs`, 4.10.38, Apache-2.0), geladen erst beim ersten PDF. **Office:** OneDrive wandelt in PDF um. **Text:** direkt. **Fotos, Videos, Ton:** wie bisher `RB_MEDIEN`.
- **Ausweg:** „OneDrive“ oben rechts; bei Fehlern und unbekannten Dateien groß in der Mitte. Alte Einträge nur mit Outlook-Link gehen weiter nach Outlook.
- **Test:** `tests/unterlagen-c207-test.js` im Repo der Startseite.
