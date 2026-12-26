/* Kalender – gemeinsame Rechenregeln (C221): macht aus kalender-daten.json die Übersicht „rueb-cockpit“ 1.
   EINE Stelle für drei Leser: Kalender (kern.js, schreibt damit kalender.json), Startseite (cockpit.js) und Vorlesen (sprachbefehl.js).
   Rein: kein Netz, keine Oberfläche, schreibt nichts. Alles hängt an window.RB_TAGE, damit sich Namen der Seiten nicht stören.
   Bei Änderungen ?v= an allen drei Stellen hochzählen: kalender/index.html, /index.html, /sprachbefehl.js (DIREKT). */
(function () {
"use strict";

/* ---------- Datum (immer als "JJJJ-MM-TT", gerechnet in UTC, damit keine Zeitzone verschiebt) ---------- */
const heute = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const zuDatum = (iso) => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)));
const zuIso = (d) => d.toISOString().slice(0, 10);
const plusTage = (iso, n) => { const d = zuDatum(iso); d.setUTCDate(d.getUTCDate() + n); return zuIso(d); };
const tageIm = (j, m) => new Date(Date.UTC(j, m + 1, 0)).getUTCDate(); // m: 0–11
function plusMonate(iso, n, tag) {
  const d = zuDatum(iso);
  const m = d.getUTCMonth() + n, j = d.getUTCFullYear() + Math.floor(m / 12), mm = ((m % 12) + 12) % 12;
  return zuIso(new Date(Date.UTC(j, mm, Math.min(tag || d.getUTCDate(), tageIm(j, mm)))));
}

/* ---------- Wiederholung ---------- */
function naechstes(iso, r, tag) {
  const n = Math.max(1, r.intervall || 1);
  if (r.einheit === "tag") return plusTage(iso, n);
  if (r.einheit === "werktag") { let d = iso; for (let i = 0; i < n; i++) { do d = plusTage(d, 1); while ([0, 6].includes(new Date(d + "T12:00:00").getDay())); } return d; }
  if (r.einheit === "woche") return plusTage(iso, 7 * n);
  if (r.einheit === "monat") return plusMonate(iso, n, tag);
  return plusMonate(iso, 12 * n, tag);
}
// Alle Tage, an denen ein (wiederkehrender) Termin im Bereich [von, bis] liegt
function vorkommen(t, von, bis) {
  const aus = [], dauer = t.ende && t.ende > t.datum ? (zuDatum(t.ende) - zuDatum(t.datum)) / 864e5 : 0;
  const tag = +t.datum.slice(8, 10);
  let d = t.datum, i = 0;
  while (d <= bis && i++ < 5000) {
    if (t.rhythmus?.bis && d > t.rhythmus.bis) break;   // Ende der Serie und ausgefallene Tage (C189)
    if (plusTage(d, dauer) >= von && !t.rhythmus?.ohne?.includes(d)) aus.push(d);
    if (!t.rhythmus) break;
    d = naechstes(d, t.rhythmus, tag);
  }
  return aus.map((start) => ({ start, ende: plusTage(start, dauer) }));
}

/* ---------- Gesetzliche Feiertage Baden-Württemberg (berechnet, nur Anzeige) ---------- */
function ostersonntag(j) {
  const a = j % 19, b = Math.floor(j / 100), c = j % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const monat = Math.floor((h + l - 7 * m + 114) / 31), tag = ((h + l - 7 * m + 114) % 31) + 1;
  return `${j}-${String(monat).padStart(2, "0")}-${String(tag).padStart(2, "0")}`;
}
const FEIERTAGE_CACHE = {};
function feiertageBW(j) {
  if (FEIERTAGE_CACHE[j]) return FEIERTAGE_CACHE[j];
  const o = ostersonntag(j);
  return (FEIERTAGE_CACHE[j] = [
    [`${j}-01-01`, "Neujahr"], [`${j}-01-06`, "Heilige Drei Könige"], [plusTage(o, -2), "Karfreitag"], [plusTage(o, 1), "Ostermontag"],
    [`${j}-05-01`, "Tag der Arbeit"], [plusTage(o, 39), "Christi Himmelfahrt"], [plusTage(o, 50), "Pfingstmontag"], [plusTage(o, 60), "Fronleichnam"],
    [`${j}-10-03`, "Tag der Deutschen Einheit"], [`${j}-11-01`, "Allerheiligen"], [`${j}-12-25`, "1. Weihnachtstag"], [`${j}-12-26`, "2. Weihnachtstag"],
  ].map(([datum, titel]) => ({ id: "fest:" + datum, datum, titel, fest: true })));
}
/* ---------- Schulferien Baden-Württemberg (C11, nur Anzeige) ----------
   Stand vom 16.12.2026 aus OpenHolidays (Daten der Kultusministerien). Die App frischt die Liste einmal im Monat
   im Browser auf (openholidaysapi.org) und legt sie im Gerätespeicher ab. Einzelne schulfreie Tage (z. B. Gründonnerstag)
   sind dabei; bewegliche Ferientage legt jede Schule selbst fest und fehlen hier. */
const SCHULFERIEN_BW = [
  ["2026-07-30", "2026-09-12", "Sommerferien"],
  ["2026-10-26", "2026-10-30", "Herbstferien"],
  ["2026-10-31", "2026-10-31", "Reformationsfest"],
  ["2026-12-23", "2027-01-09", "Weihnachtsferien"],
  ["2027-03-25", "2027-03-25", "Gründonnerstag"],
  ["2027-03-30", "2027-04-03", "Osterferien"],
  ["2027-05-18", "2027-05-29", "Pfingstferien"],
  ["2027-07-29", "2027-09-11", "Sommerferien"],
  ["2027-11-02", "2027-11-06", "Herbstferien"],
  ["2027-12-23", "2028-01-08", "Weihnachtsferien"],
  ["2028-04-13", "2028-04-13", "Gründonnerstag"],
  ["2028-04-18", "2028-04-22", "Osterferien"],
  ["2028-06-06", "2028-06-17", "Pfingstferien"],
  ["2028-07-27", "2028-09-09", "Sommerferien"]
];

/* ---------- Jahresdaten (C78): was einmal im Jahr neu geladen werden muss ---------- */
const JAHRESDATEN_LINKS = {
  abfall: "https://www.stockach.de/leben-und-service/buergerservice/abfall--und-abwasserbeseitigung",
  ferien: "https://km.baden-wuerttemberg.de/de/service/ferientermine",
};
function jahresdaten(d, h = heute(), ferien = SCHULFERIEN_BW) {
  const abfallBis = d.aufgaben.filter((a) => a.quelle === "abfallkalender" && a.abfuhr).map((a) => a.abfuhr).sort().pop() || "";
  const ferienBis = ferien.map((x) => x[1]).sort().pop() || "";
  return [
    { id: "abfall", titel: "Abfallkalender", bis: abfallBis, faellig: !abfallBis || abfallBis < plusTage(h, 45), link: JAHRESDATEN_LINKS.abfall,
      hilfe: "Die Stadt veröffentlicht den Kalender fürs neue Jahr meist im November. Datei (.ics) in den Kalender-Ordner im OneDrive legen – die App bietet sie dann selbst an – oder unter Mehr → Abfallkalender importieren." },
    { id: "ferien", titel: "Schulferien Baden-Württemberg", bis: ferienBis, faellig: !ferienBis || ferienBis < plusTage(h, 270), link: JAHRESDATEN_LINKS.ferien,
      hilfe: "Lädt die App einmal im Monat selbst. Klappt das nicht, „Jetzt neu laden“ tippen oder die Termine beim Kultusministerium nachsehen." },
  ];
}
function feiertageZwischen(von, bis) {
  const aus = [];
  for (let j = +von.slice(0, 4); j <= +bis.slice(0, 4); j++) aus.push(...feiertageBW(j).filter((f) => f.datum >= von && f.datum <= bis));
  return aus;
}

/* ---------- Farbe gehört der Person; Kinder stehen nur in den Daten (C189) ---------- */
const PERSON_FARBE = { "Peter": "#4a7cff", "Jana": "#7ccf3c", "Peter & Jana": "#4a7cff,#7ccf3c", "Kinder": "#e5b84b", "Familie": "#a78bfa" };
const GEBURTSTAG_FARBE = "#ec5fb0";
// Nur echte Geburtstage (Termine) – Aufgaben mit dem Wort „Geburtstag“ (Geschenk, Blumen …) behalten die Personenfarbe (C126)
// Feier, Essen, Geschenk: kein Geburtstag, gehört in den Kalender der Person (C189)
const istGeburtstag = (x) => /geburtstag/i.test(x?.titel || "") && !/geburtstags?-?\s?(feier|party|essen|kaffee|brunch|geschenk)/i.test(x.titel) && !(x && ("faellig" in x || "erledigt" in x || x.art === "aufgabe"));
const KIND_FARBEN = [["#f08c4a", "Orange"], ["#2fb5a0", "Türkis"], ["#c08a5e", "Braun"], ["#a9ab45", "Oliv"], ["#7f9bb3", "Graublau"]];
const kinder = (d) => (Array.isArray(d?.kinder) ? d.kinder : []).filter((k) => k && k.name);
const kindVon = (p, d) => (p ? kinder(d).find((k) => k.name === p) : null);
const kindNr = (k) => (KIND_FARBEN[k.farbe - 1] ? +k.farbe : 1);
function personFarbe(p, d) { const k = kindVon(p, d); return PERSON_FARBE[p] || (k ? KIND_FARBEN[kindNr(k) - 1][0] : "#9a9a9a"); }
function eintragFarbe(x, d) { return istGeburtstag(x) ? GEBURTSTAG_FARBE : personFarbe(x?.person, d); }

/* ---------- Erinnerung: Einträge mit Uhrzeit, Standard 30 Minuten vorher. erinnern = 0 heißt keine Erinnerung ---------- */
const ERINNERN_STANDARD = 30;
function erinnerungIso(datum, zeit, erinnern) {
  if (!datum || !zeit) return undefined;
  let min = erinnern == null || erinnern === "" ? ERINNERN_STANDARD : +erinnern;
  if (!min) return undefined;
  if (min < 0) min = 0;   // -1 = genau zur Uhrzeit (C11, Müll am Vorabend 19 Uhr)
  const d = new Date(`${datum}T${zeit}:00`);   // Ortszeit des Geräts
  if (isNaN(d)) return undefined;
  return new Date(d.getTime() - min * 60e3).toISOString().slice(0, 19) + "Z";
}

/* ---------- Wiedervorlage: Ordner/Dateien „JJJJ-MM-TT Titel“ ---------- */
function wiedervorlagenAus(liste) {
  return (liste || []).map((x) => {
    const m = /^(\d{4}-\d{2}-\d{2})\s+(.+?)(\.[a-z0-9]{2,5})?$/i.exec(x.name);
    if (!m) return null;
    const person = /\bPeter\b/.test(m[2]) && /\bJana\b/.test(m[2]) ? "Peter & Jana" : /\bPeter\b/.test(m[2]) ? "Peter" : /\bJana\b/.test(m[2]) ? "Jana" : "";
    return { id: "wv:" + x.name, datum: m[1], titel: m[2], person, link: x.webUrl, wv: true };
  }).filter(Boolean).sort((a, b) => a.datum.localeCompare(b.datum));
}
// Wiedervorlagen aus der letzten Übergabedatei, falls der Ordner selbst nicht gelesen wurde
const WV_TITEL = "Wiedervorlage: ";
const wvAusUebergabe = (u) => (Array.isArray(u?.eintraege) ? u.eintraege : []).filter((e) => String(e.id).startsWith("wv:"))
  .map((e) => ({ id: e.id, datum: e.datum, titel: String(e.titel || "").replace(WV_TITEL, ""), person: e.person || "", link: e.link, wv: true }));

/* ---------- Übersicht (Format „rueb-cockpit“ 1, siehe README) ---------- */
const COCKPIT_TAGE = 14;
function uebersicht(d, { wv = [], ferien = SCHULFERIEN_BW } = {}) {
  const h = heute(), bis = plusTage(h, COCKPIT_TAGE), e = [];
  for (const a of d.aufgaben) {
    if (a.erledigt || !a.faellig || a.faellig > bis) continue;
    e.push({ id: a.id, art: "aufgabe", titel: kindVon(a.person, d) ? `${a.person}: ${a.titel}` : a.titel, datum: a.faellig, zeit: a.zeit || undefined, ort: a.ort || undefined, erinnerung: erinnerungIso(a.faellig, a.zeit, a.erinnern),
      person: kindVon(a.person, d) ? "Kinder" : a.person || "", bereich: a.bereich || "", farbe: eintragFarbe(a, d), ueberfaellig: a.faellig < h, wiederkehrend: !!a.rhythmus });
  }
  for (const t of d.termine) for (const v of vorkommen(t, h, bis)) {
    e.push({ id: t.id + "@" + v.start, art: "termin", titel: kindVon(t.person, d) && !istGeburtstag(t) ? `${t.person}: ${t.titel}` : t.titel, datum: v.start, bis: v.ende !== v.start ? v.ende : undefined, zeit: t.zeit || undefined, ort: t.ort || undefined, erinnerung: erinnerungIso(v.start, t.zeit, t.erinnern), person: kindVon(t.person, d) ? "Kinder" : t.person || "", bereich: t.bereich || "", farbe: eintragFarbe(t, d), ueberfaellig: false });
  }
  for (const w of wv || []) if (w.datum <= bis) e.push({ id: w.id, art: "aufgabe", titel: WV_TITEL + w.titel, datum: w.datum, person: w.person, bereich: "Wiedervorlage", link: w.link, farbe: eintragFarbe(w, d), ueberfaellig: w.datum < h });
  for (const f of feiertageZwischen(h, bis)) e.push({ id: f.id, art: "termin", titel: f.titel, datum: f.datum, bereich: "Feiertag", farbe: "#8a8884", ueberfaellig: false });
  for (const [start, ende, titel] of ferien) if (start >= h && start <= bis) e.push({ id: "ferien:" + start, art: "termin", titel: start === ende ? `Schulfrei: ${titel}` : `${titel} beginnen`, datum: start, bis: ende !== start ? ende : undefined, bereich: "Schulferien", farbe: "#8a8884", ueberfaellig: false });
  for (const j of jahresdaten(d, h, ferien)) if (j.faellig) e.push({ id: "jahresdaten:" + j.id, art: "hinweis", titel: `Jahresdaten erneuern: ${j.titel}`, datum: h, bereich: "Jahresdaten", link: "https://rueb-verwaltung.github.io/kalender/#mehr", ueberfaellig: false });
  e.sort((a, b) => (a.datum + (a.zeit || "")).localeCompare(b.datum + (b.zeit || "")));
  return { format: "rueb-cockpit", version: 1, modul: "kalender", name: "Kalender", link: "https://rueb-verwaltung.github.io/kalender/", stand: new Date().toISOString(), tage: COCKPIT_TAGE,
    zaehler: { ueberfaellig: e.filter((x) => x.ueberfaellig).length, heute: e.filter((x) => x.datum === h).length }, eintraege: e,
    // Offene Zurufe (C43/C56) für die Pinnwand der Startseite, auch ohne Datum
    zurufe: d.aufgaben.filter((a) => a.zuruf && !a.erledigt).map((a) => ({ id: a.id, titel: a.titel, an: a.person || "", von: a.von || "", datum: a.faellig || undefined, angelegt: a.angelegt })) };
}

/* Für Leser außerhalb des Kalenders: roh = kalender-daten.json, uebergabe = letzte kalender.json.
   Ergebnis null = nicht brauchbar, dann gilt die Übergabedatei. */
function ausDaten(roh, uebergabe, { wv, ferien } = {}) {
  if (!Array.isArray(roh?.aufgaben) || !Array.isArray(roh?.termine)) return null;
  try { return uebersicht(roh, { wv: wv || wvAusUebergabe(uebergabe), ferien: ferien || ferienVomGeraet() }); }
  catch (e) { console.warn("Kalenderdaten", e); return null; }
}
// Der Kalender frischt die Ferien einmal im Monat auf und merkt sie auf dem Gerät (gleiche Adresse)
function ferienVomGeraet() {
  try { const l = JSON.parse(localStorage.getItem("ka.schulferien") || "null")?.liste; return Array.isArray(l) && l.length ? l : SCHULFERIEN_BW; }
  catch { return SCHULFERIEN_BW; }
}

window.RB_TAGE = { heute, zuDatum, zuIso, plusTage, tageIm, plusMonate, naechstes, vorkommen, ostersonntag, feiertageBW, feiertageZwischen, SCHULFERIEN_BW, jahresdaten,
  PERSON_FARBE, GEBURTSTAG_FARBE, istGeburtstag, KIND_FARBEN, kinder, kindVon, kindNr, personFarbe, eintragFarbe, ERINNERN_STANDARD, erinnerungIso,
  wiedervorlagenAus, uebersicht, ausDaten };
})();
