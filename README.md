# Rüb Kalender

Kalender mit integrierten Aufgaben (einmalig und wiederkehrend) als PWA. Läuft ohne Build-Schritt auf GitHub Pages.

- **Daten:** OneDrive `Kalender App/kalender-daten.json` (Zugriff über Microsoft Graph). Das Repo enthält keine Daten.
- **Export:** nach jeder Änderung `Kalender App/Export/Kalender aktuell.ics` (lesbar in Outlook, Google und Apple) und `Aufgaben aktuell.xlsx` (Excel). Beim ersten Öffnen im Monat zusätzlich eine Archivkopie unter `Export/Archiv/JJJJ-MM …`.
- **Import:** eine Outlook-Aufgabenliste (.xlsx) oder der eigene Excel-Export. Doppelte Einträge werden übersprungen.
- **Eigenständiges Modul:** kein gemeinsamer Code mit Real Cash oder Scan-Eingang.
- **Abhängigkeit:** JSZip (MIT-Lizenz, siehe `lib/`).
- **Cockpit:** Schreibt täglich beim ersten Öffnen und nach jeder Änderung `Rüb Cockpit/kalender.json` (Überfälliges und die nächsten 14 Tage) für die Tagesansicht der Startseite.
