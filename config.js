// Einstellungen für die Anmeldung bei Microsoft.
// Genutzt wird dieselbe App-Registrierung wie bei Real Cash. Dort muss zusätzlich
// die Umleitungs-URI dieser App eingetragen sein (siehe README.md).
window.KAL_CONFIG = {
  clientId: "d6c8954f-e242-407e-a7d3-45919bc259c7",
  tenantId: "6340eda6-50c9-41ee-97fc-6651dae5e2a6",
  // Ordner im OneDrive (relativ zu „Dokumente“)
  datei: "Kalender App/kalender-daten.json",   // alle Termine und Aufgaben
  export: "Kalender App/Export",               // Kalender (.ics) und Aufgaben (.xlsx), immer aktuell
  archiv: "Kalender App/Export/Archiv",         // eine Sicherung pro Monat
  anhaenge: "Kalender App/Anhänge",             // Dateien und E-Mails (.eml), die an Aufgaben hängen (auch aus dem Büro)
  erledigt: "Kalender App/Erledigte Aufgaben",  // Vorschlag für die Ablage; gewählt wird unter Mehr (C157)
  cockpit: "Rüb Cockpit/kalender.json",         // Übergabe an die Tagesansicht der Startseite
  realcash: "Rüb Cockpit/realcash.json",         // Mindestbestand und Kontostand je Tag aus Real Cash (nur lesen, C192)
  wiedervorlage: "Wiedervorlage",                // Ordner „JJJJ-MM-TT Titel“ erscheinen als Wiedervorlage (nur lesen)
  meldungen: "Rüb Cockpit/Meldungen",
  eingang: "Kalender App/Eingang",              // Vorschläge (Post → Aufgabe, Claude); Übernahme nur per Knopf           // eine Datei je Meldung; Power Automate schickt sie als Push und löscht sie
};
