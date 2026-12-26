/* Kalender – Kern ohne Oberfläche: Datum, Wiederholung, Import, Export.
   Export: Kalender als .ics (RFC 5545, liest Outlook, Google, Apple), Aufgaben als .xlsx (Excel, Numbers, Google Tabellen).
   Die Excel-Datei lässt sich wieder importieren – so bleibt nichts an diese App gebunden. */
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
const datumDe = (iso) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "");
const WT = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const wochentag = (iso) => WT[zuDatum(iso).getUTCDay()];

/* ---------- Wiederholung: { einheit: "tag"|"woche"|"monat"|"jahr", intervall: n } ---------- */
const EINHEITEN = [["", "Keine"], ["tag", "Täglich"], ["werktag", "Jeden Werktag (Mo–Fr)"], ["woche", "Wöchentlich"], ["monat", "Monatlich"], ["monat3", "Vierteljährlich"], ["monat6", "Halbjährlich"], ["jahr", "Jährlich"]];
// Auswahl ↔ gespeicherte Wiederholung: „monat3“ = { einheit: "monat", intervall: 3 } (Datenformat bleibt gleich)
const einheitWahl = (r) => !r ? "" : r.einheit === "monat" && (r.intervall === 3 || r.intervall === 6) ? "monat" + r.intervall : r.einheit;
function rhythmusText(r) {
  if (!r) return "einmalig";
  if (r.bis) return `${rhythmusText({ ...r, bis: "" })} bis ${datumDe(r.bis)}`;   // Serie mit Ende (C189)
  const n = r.intervall || 1;
  if (r.einheit === "monat" && n === 6) return "halbjährlich";
  if (r.einheit === "monat" && n === 3) return "vierteljährlich";
  if (r.einheit === "werktag") return n === 1 ? "jeden Werktag" : `alle ${n} Werktage`;
  const t = { tag: ["täglich", "Tage"], woche: ["wöchentlich", "Wochen"], monat: ["monatlich", "Monate"], jahr: ["jährlich", "Jahre"] }[r.einheit];
  return !t ? "einmalig" : n === 1 ? t[0] : `alle ${n} ${t[1]}`;
}
function naechstes(iso, r, tag) {
  const n = Math.max(1, r.intervall || 1);
  if (r.einheit === "tag") return plusTage(iso, n);
  if (r.einheit === "werktag") { let d = iso; for (let i = 0; i < n; i++) { do d = plusTage(d, 1); while ([0, 6].includes(new Date(d + "T12:00:00").getDay())); } return d; }
  if (r.einheit === "woche") return plusTage(iso, 7 * n);
  if (r.einheit === "monat") return plusMonate(iso, n, tag);
  return plusMonate(iso, 12 * n, tag);
}
// Nächste Fälligkeit nach dem Erledigen: ab der alten Fälligkeit weiter, bis sie nach heute liegt
function naechsteFaelligkeit(a, h = heute()) {
  if (!a.rhythmus || !a.faellig) return null;
  const tag = a.rhythmus.tag || +a.faellig.slice(8, 10);
  let f = naechstes(a.faellig, a.rhythmus, tag), i = 0;
  while (f <= h && i++ < 5000) f = naechstes(f, a.rhythmus, tag);
  return f;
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
let FERIEN_LISTE = SCHULFERIEN_BW;
function ferienZwischen(von, bis) {
  const aus = [];
  for (const [start, ende, titel] of FERIEN_LISTE) {
    if (ende < von || start > bis) continue;
    for (let d = start > von ? start : von; d <= ende && d <= bis; d = plusTage(d, 1)) aus.push({ id: "ferien:" + start + ":" + d, datum: d, start, ende, titel });
  }
  return aus;
}
/* ---------- Jahresdaten (C78) ----------
   Was einmal im Jahr neu geladen werden muss. Die App erkennt selbst, wann es knapp wird – ohne KI:
   Abfallkalender (letzter bekannter Abfuhrtag < 45 Tage voraus) und Schulferien (letzte bekannte Ferien < 270 Tage voraus). */
const JAHRESDATEN_LINKS = {
  abfall: "https://www.stockach.de/leben-und-service/buergerservice/abfall--und-abwasserbeseitigung",
  ferien: "https://km.baden-wuerttemberg.de/de/service/ferientermine",
};
function jahresdaten(d = S.daten, h = heute()) {
  const abfallBis = d.aufgaben.filter((a) => a.quelle === "abfallkalender" && a.abfuhr).map((a) => a.abfuhr).sort().pop() || "";
  const ferienBis = FERIEN_LISTE.map((x) => x[1]).sort().pop() || "";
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

/* ---------- Wiedervorlage: Ordner/Dateien „JJJJ-MM-TT Titel“ im OneDrive (nur lesen) ---------- */
async function wiedervorlagenLesen() {
  if (!CFG.wiedervorlage) return [];
  const j = await graph(`${pfadUrl(CFG.wiedervorlage)}:/children?$select=name,webUrl,folder,file&$top=200`);
  return (j?.value || []).map((x) => {
    const m = /^(\d{4}-\d{2}-\d{2})\s+(.+?)(\.[a-z0-9]{2,5})?$/i.exec(x.name);
    if (!m) return null;
    const person = /\bPeter\b/.test(m[2]) && /\bJana\b/.test(m[2]) ? "Peter & Jana" : /\bPeter\b/.test(m[2]) ? "Peter" : /\bJana\b/.test(m[2]) ? "Jana" : "";
    return { id: "wv:" + x.name, datum: m[1], titel: m[2], person, link: x.webUrl, wv: true };
  }).filter(Boolean).sort((a, b) => a.datum.localeCompare(b.datum));
}

/* ---------- Vorschläge: „Kalender App/Eingang/*.json“ im Format rueb-vorschlag (sammlung „eintraege“) ---------- */
async function vorschlaegeLesen() {
  if (!CFG.eingang) return [];
  const dateien = (await OD.liste(CFG.eingang)).filter((f) => f.file && /\.json$/i.test(f.name) && (f["@microsoft.graph.downloadUrl"] || f.id));
  return (await Promise.all(dateien.map(async (f) => {
    try {
      const j = await OD.listenJson(f);
      // C204: Ergänzung einer bestehenden Aufgabe; eine neuere Fassung bleibt unberührt liegen
      if (j?.format === ERGAENZEN.FORMAT) {
        const e = Array.isArray(j.eintraege) && Number(j.version || 1) <= ERGAENZEN.VERSION ? j.eintraege.filter((x) => x && x.id && x.kennung) : [];
        return { ...j, sofort: false, ergaenzen: true, datei: f.name, geaendert: f.lastModifiedDateTime || "", eintraege: e };
      }
      if (!(j?.format === "rueb-vorschlag" && Array.isArray(j.eintraege))) return null;
      const v = { ...j, datei: f.name, geaendert: f.lastModifiedDateTime || "", eintraege: j.eintraege.filter((e) => e && (e.titel || e.sprache)) };
      // Sofort-Befehle, die länger als 24 h liegen, nicht mehr still übernehmen („morgen“ wäre falsch) – zur Prüfung zeigen
      if (v.sofort && v.geaendert && Date.now() - Date.parse(v.geaendert) > 24 * 3600e3) {
        v.sofort = false;
        v.titel = `Älterer ${v.titel || "Sprachbefehl"} vom ${new Date(v.geaendert).toLocaleDateString("de-DE")} – bitte prüfen (Datum ggf. anpassen)`;
      }
      return v;
    } catch { return null; }
  }))).filter((v) => v && v.eintraege.length);
}

/* ---------- Bestehende Aufgabe ergänzen (C204, Format siehe ergaenzen.js) ----------
   aufgabe.ergaenzt [kennung, …]: schon übernommene Ergänzungen (neues Feld). Damit wirkt jede genau einmal, auch wenn die
   Eingangsdatei liegen bleibt oder zwei Handys gleichzeitig öffnen. */
const traegt = (x, kennung) => Array.isArray(x?.ergaenzt) && x.ergaenzt.includes(kennung);
// { art: "schon" } übernommen · { art: "bereit" } · { art: "offen", grund, text } geht nicht mehr ohne Entscheidung
function ergaenzungStand(d, e) {
  if (d.aufgaben.some((a) => traegt(a, e.kennung)) || (d.archiv || []).some((y) => traegt(y.eintrag, e.kennung))) return { art: "schon" };
  const a = d.aufgaben.find((x) => x.id === e.id);
  if (!a) {
    const y = (d.archiv || []).filter((x) => x.ref === e.id).pop();
    if (d.termine.some((t) => t.id === e.id)) return { art: "offen", grund: "termin", text: "ist inzwischen ein Termin" };
    return { art: "offen", grund: "weg", alt: y?.eintrag, text: y ? `ist inzwischen ${y.grund === "erledigt" ? "erledigt" : "archiviert"} (${datumDe(String(y.am).slice(0, 10))}${y.wer ? ", " + y.wer : ""})` : "gibt es nicht mehr" };
  }
  if (a.erledigt) return { art: "offen", grund: "weg", alt: a, text: `ist inzwischen erledigt (${datumDe(String(a.erledigt).slice(0, 10))})` };
  // Serie wurde seit der Auswahl abgehakt oder verschoben: Das alte neue Datum könnte sie zurückwerfen
  if (a.rhythmus && ERGAENZEN.istDatum(e.datum) && (a.faellig || "") !== (e.bisher || "") && a.faellig !== e.datum)
    return { art: "offen", grund: "serie", text: `wiederholt sich und steht inzwischen auf ${ERGAENZEN.lesbar(a.faellig)}` };
  return { art: "bereit" };
}
const gleicheUnterlage = (b, c) => !!((b.id && b.id === c.id) || (b.url && b.url === c.url));
// Im Mutator von speichern(…): Notiz anhängen, Datum nur wenn gewählt, Unterlagen dazu; alles andere bleibt
function ergaenzungAnwenden(d, e, trotzdem = false) {
  const stand = ergaenzungStand(d, e);
  if (stand.art !== "bereit" && !(trotzdem && stand.grund === "serie")) return stand;
  const a = d.aufgaben.find((x) => x.id === e.id), text = String(e.text || "").trim();
  if (text) a.notiz = `${a.notiz ? a.notiz + (/\n$/.test(a.notiz) ? "" : "\n") : ""}${datumDe(ERGAENZEN.istDatum(e.am) ? e.am : heute())}: ${text}`;
  if (ERGAENZEN.istDatum(e.datum)) a.faellig = e.datum;
  unterlagenDazu(a, e.unterlagen);
  a.ergaenzt = [...(Array.isArray(a.ergaenzt) ? a.ergaenzt : []), e.kennung];
  return { art: "neu" };
}
function unterlagenDazu(a, liste) {
  for (const b of Array.isArray(liste) ? liste : []) {
    if (!b || typeof b !== "object" || !(b.id || b.url) || unterlagen(a).some((c) => gleicheUnterlage(b, c))) continue;
    if (!a.bezug || typeof a.bezug !== "object") a.bezug = b;
    else a.anlagen = [...(Array.isArray(a.anlagen) ? a.anlagen : []), b];
  }
}
// Die Aufgabe war gerade im Bearbeiten-Fenster offen, als eine Ergänzung dazukam: Sichern darf sie nicht überschreiben
function ergaenzungBehalten(alt, x, w, anlagen) {
  if ((alt?.ergaenzt || []).length <= (x.ergaenzt || []).length) return { w, anlagen };
  const vorher = x.notiz || "", jetzt = alt.notiz || "", dazu = (jetzt.startsWith(vorher) ? jetzt.slice(vorher.length) : jetzt).replace(/^\n+/, "");
  const neu = unterlagen(alt).filter((b) => !unterlagen(x).some((c) => gleicheUnterlage(b, c)) && !anlagen.some((c) => gleicheUnterlage(b, c)));
  return { w: { ...w, notiz: [w.notiz, dazu].filter(Boolean).join("\n"), datum: w.datum === (x.faellig || "") ? alt.faellig || "" : w.datum }, anlagen: [...anlagen, ...neu] };
}

/* ---------- Kennzeichnung: Farbe je Bereich, Kürzel je Person ---------- */
const FARBEN = ["#5b9cf5", "#4cc38a", "#e5b84b", "#f08c4a", "#a78bfa", "#3cc7c7", "#f07fb0", "#9a9a9a"];
const FARB_REGELN = [
  [/privat/i, "#5b9cf5"], [/allgemein/i, "#9a9a9a"], [/eltern/i, "#e5b84b"], [/verwaltung/i, "#3cc7c7"],
  [/immobil|vermiet|mieter|wohnung/i, "#4cc38a"], [/bau/i, "#f08c4a"],
  [/finanz|bank|krypto|steuer|depot/i, "#a78bfa"],
];
// Bereiche mit fester Farbe (C121): d.bereiche = [{ name, farbe }] in den Kalenderdaten (optional, abwärtskompatibel)
const definierteBereiche = (d = (typeof S !== "undefined" ? S.daten : null)) => (Array.isArray(d?.bereiche) ? d.bereiche.filter((b) => b && b.name) : []);
function bereichFarbe(bereich) {
  if (!bereich) return "#9a9a9a";
  const def = definierteBereiche().find((b) => b.name.toLowerCase() === String(bereich).toLowerCase());
  if (def?.farbe) return def.farbe;
  for (const [re, f] of FARB_REGELN) if (re.test(bereich)) return f;
  let h = 0; for (const c of bereich) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return FARBEN[h % FARBEN.length];
}
// Farbe gehört der Person: Peter blau, Jana grün, beide blau-grün, ohne Zuständigkeit grau
const PERSON_FARBE = { "Peter": "#4a7cff", "Jana": "#7ccf3c", "Peter & Jana": "#4a7cff,#7ccf3c", "Kinder": "#e5b84b", "Familie": "#a78bfa" };
const GEBURTSTAG_FARBE = "#ec5fb0";
// Nur echte Geburtstage (Termine) – Aufgaben mit dem Wort „Geburtstag“ (Geschenk, Blumen …) behalten die Personenfarbe (C126)
// Feier, Essen, Geschenk: kein Geburtstag, gehört in den Kalender der Person (C189)
const istGeburtstag = (x) => /geburtstag/i.test(x?.titel || "") && !/geburtstags?-?\s?(feier|party|essen|kaffee|brunch|geschenk)/i.test(x.titel) && !(x && ("faellig" in x || "erledigt" in x || x.art === "aufgabe"));
/* Geburtstage erinnern (C100): Standard 7 Tage vorher, am Vortag und am Tag selbst, jeweils 9 Uhr.
   Änderbar unter Mehr › Geburtstage; gespeichert als d.geburtstagErinnern = [Tage vorher, …] (optional, abwärtskompatibel). */
const GEB_WAHL = [[14, "2 Wochen"], [7, "1 Woche"], [3, "3 Tage"], [1, "Vortag"], [0, "am Tag"]];
const GEB_STANDARD = [7, 1, 0], GEB_UHR = 9;
const gebErinnern = (d = S.daten) => (Array.isArray(d?.geburtstagErinnern) ? d.geburtstagErinnern : GEB_STANDARD).filter((n) => Number.isInteger(n) && n >= 0).sort((a, b) => b - a);
const gebErinnernText = (d) => { const l = gebErinnern(d); return l.length ? l.map((n) => GEB_WAHL.find(([w]) => w === n)?.[1] || n + " Tage").join(", ") + ` · ${GEB_UHR} Uhr` : "keine Erinnerung"; };
// iCalendar-Alarm relativ zum Beginn: ganztägig beginnt um 0 Uhr → n Tage vorher um 9 Uhr = −(n·24 − 9) Std.
function gebAlarme(t, d) {
  return gebErinnern(d).flatMap((n) => {
    let trig;
    if (t.zeit) trig = n ? `-P${n}D` : "-PT1H";
    else { const std = n * 24 - GEB_UHR; trig = std > 0 ? `-P${Math.floor(std / 24) ? Math.floor(std / 24) + "D" : ""}T${std % 24}H`.replace("PT0H", "PT0M").replace(/T0H$/, "") : `PT${-std}H`; }
    const text = n === 0 ? `Heute: ${t.titel}` : n === 1 ? `Morgen: ${t.titel}` : `In ${n} Tagen: ${t.titel}`;
    return ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${text.replace(/[,;\\]/g, (z) => "\\" + z)}`, `TRIGGER:${trig}`, "END:VALARM"];
  });
}
/* Je Kind ein eigener Kalender (C189): d.kinder = [{ name, farbe: 1–5 }], nur in den Daten, nie im Code */
const KIND_FARBEN = [["#f08c4a", "Orange"], ["#2fb5a0", "Türkis"], ["#c08a5e", "Braun"], ["#a9ab45", "Oliv"], ["#7f9bb3", "Graublau"]];
const kinder = (d = S.daten) => (Array.isArray(d?.kinder) ? d.kinder : []).filter((k) => k && k.name);
const kindVon = (p, d) => (p ? kinder(d).find((k) => k.name === p) : null);
const kindNr = (k) => (KIND_FARBEN[k.farbe - 1] ? +k.farbe : 1);
function personFarbe(p) { const k = kindVon(p); return PERSON_FARBE[p] || (k ? KIND_FARBEN[kindNr(k) - 1][0] : "#9a9a9a"); }
// Anzeige über CSS-Variablen (app.css), damit jede Farbe auch im hellen Modus genug Kontrast hat
const PERSON_VAR = { "Peter": "var(--p-peter)", "Jana": "var(--p-jana)", "Peter & Jana": "var(--p-beide)", "Kinder": "var(--p-kinder)", "Familie": "var(--p-familie)" };
function personFlaeche(p) { const k = kindVon(p); return PERSON_VAR[p] || (k ? `var(--p-k${kindNr(k)})` : "var(--p-ohne)"); }
// Farbe eines Eintrags: Geburtstage pink, sonst die Farbe der Person (Rot bleibt für Überfälliges)
function eintragFarbe(x) { return istGeburtstag(x) ? GEBURTSTAG_FARBE : personFarbe(x?.person); }
function eintragFlaeche(x) { return istGeburtstag(x) ? "var(--p-geb)" : personFlaeche(x?.person); }
function personKurz(p) { return p === "Peter & Jana" ? "P+J" : p === "Peter" ? "P" : p === "Jana" ? "J" : ""; }

/* ---------- Import ---------- */
// Outlook-Titel „Jahr (jedes 2.) - Privat - Peter - TÜV Audi A3“ → Rhythmus, Bereich, Person, Titel
const PERSONEN = ["Peter", "Jana", "Peter & Jana", "Kinder", "Familie"];
function outlookTitel(titel, kategorie) {
  const teile = String(titel).split(" - ").map((t) => t.trim());
  const r = teile.length >= 3 ? rhythmusAusWort(teile[0]) : null;
  if (!r) return { titel: String(titel).trim(), bereich: "", person: kategorie || "", rhythmus: null };
  const rest = teile.slice(1);
  if (rest.length >= 3 && PERSONEN.includes(rest[1])) return { titel: rest.slice(2).join(" - "), bereich: rest[0], person: rest[1], rhythmus: r };
  return { titel: rest.slice(1).join(" - "), bereich: rest[0], person: kategorie || "", rhythmus: r };
}
function rhythmusAusWort(w) {
  const m = /^Jahr \(jedes (\d+)\.\)$/.exec(w);
  if (m) return { einheit: "jahr", intervall: +m[1] };
  return { Tag: { einheit: "tag", intervall: 1 }, Woche: { einheit: "woche", intervall: 1 }, Monat: { einheit: "monat", intervall: 1 },
    Quartal: { einheit: "monat", intervall: 3 }, Halbjahr: { einheit: "monat", intervall: 6 }, Jahr: { einheit: "jahr", intervall: 1 } }[w] || null;
}
function datumAusZelle(w) {
  if (w == null || w === "") return "";
  if (typeof w === "number") return zuIso(new Date(Date.UTC(1899, 11, 30) + Math.round(w) * 864e5));
  const m = /(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(String(w));
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return /^\d{4}-\d{2}-\d{2}/.test(String(w)) ? String(w).slice(0, 10) : "";
}
// .xlsx lesen (erstes Blatt bzw. Blatt mit Namen) → Zeilen als Objekte nach Überschrift
async function xlsxLesen(buffer, blattName) {
  if (!window.JSZip) await skriptLaden("lib/jszip.min.js");
  const zip = await JSZip.loadAsync(buffer), dp = new DOMParser();
  const xml = async (p) => { const f = zip.file(p); return f ? dp.parseFromString(await f.async("string"), "application/xml") : null; };
  const ss = await xml("xl/sharedStrings.xml");
  const strings = ss ? [...ss.getElementsByTagName("si")].map((si) => [...si.getElementsByTagName("t")].map((t) => t.textContent).join("")) : [];
  const wb = await xml("xl/workbook.xml"), rels = await xml("xl/_rels/workbook.xml.rels");
  const blaetter = [...wb.getElementsByTagName("sheet")];
  const blatt = blaetter.find((b) => b.getAttribute("name") === blattName) || blaetter[0];
  const rid = blatt.getAttribute("r:id") || blatt.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
  const ziel = [...rels.getElementsByTagName("Relationship")].find((r) => r.getAttribute("Id") === rid).getAttribute("Target").replace(/^\/?(xl\/)?/, "");
  const doc = await xml("xl/" + ziel);
  const spalte = (ref) => [...ref.replace(/\d+/g, "")].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
  const zeilen = [...doc.getElementsByTagName("row")].map((row) => {
    const z = [];
    for (const c of row.getElementsByTagName("c")) {
      const t = c.getAttribute("t"), v = c.getElementsByTagName("v")[0]?.textContent;
      z[spalte(c.getAttribute("r"))] = t === "s" ? strings[+v] : t === "inlineStr" ? c.getElementsByTagName("t")[0]?.textContent : t === "str" || t === "b" ? v : v != null ? +v : "";
    }
    return z;
  });
  const kopf = (zeilen.shift() || []).map((k) => String(k ?? "").trim());
  return zeilen.filter((z) => z.some((x) => x !== undefined && x !== "")).map((z) => Object.fromEntries(kopf.map((k, i) => [k, z[i] ?? ""])));
}
// Zeilen aus Outlook-Export ODER aus dem eigenen Export → Aufgaben
function aufgabenAusZeilen(zeilen) {
  const k = Object.keys(zeilen[0] || {});
  if (k.includes("Titel") && k.includes("Einheit")) {
    return zeilen.map((z) => ({
      id: z.ID || uid(), titel: String(z.Titel), faellig: datumAusZelle(z["Fällig"]), person: z.Person || "", bereich: z.Bereich || "",
      rhythmus: z.Einheit ? { einheit: z.Einheit, intervall: +z.Intervall || 1 } : null, notiz: z.Notiz || "",
      erledigt: datumAusZelle(z["Erledigt am"]) || null, ...(z.Anleitung ? { anleitung: String(z.Anleitung) } : {}),
      ...(z.Von ? { zeit: String(z.Von).slice(0, 5), zeitEnde: z.Bis ? String(z.Bis).slice(0, 5) : "" } : {}), ...(z.Ort ? { ort: String(z.Ort) } : {}),
    }));
  }
  const betreff = k.find((x) => /betreff|subject/i.test(x)), faellig = k.find((x) => /fällig|due/i.test(x));
  if (!betreff) throw new Error("Keine Spalte „Aufgabenbetreff“ bzw. „Titel“ gefunden.");
  const kat = k.find((x) => /kategorie|categor/i.test(x)), stat = k.find((x) => /^status$/i.test(x)), notiz = k.find((x) => /notiz|notes|text/i.test(x));
  return zeilen.filter((z) => z[betreff]).map((z) => ({
    id: uid(), ...outlookTitel(z[betreff], z[kat]), faellig: datumAusZelle(z[faellig]), notiz: notiz ? String(z[notiz] || "") : "",
    erledigt: stat && /erledigt|completed/i.test(z[stat]) ? heute() : null,
  }));
}

/* ---------- Einzelne Kalender (C92) ----------
   Jeder Eintrag gehört genau einem Kalender: Geburtstag vor Abfall vor Person, sonst „Allgemein“.
   In der App erscheinen alle zusammen (Farbe je Kalender); exportiert wird jeder auch einzeln. */
const KALENDER = [
  { id: "peter", name: "Peter", farbe: "#4a7cff", flaeche: "var(--p-peter)" },
  { id: "jana", name: "Jana", farbe: "#7ccf3c", flaeche: "var(--p-jana)" },
  { id: "gemeinsam", name: "Peter & Jana", farbe: "#3fb0c0", flaeche: "var(--p-beide)" },
  { id: "kinder", name: "Kinder", farbe: "#e5b84b", flaeche: "var(--p-kinder)" },
  { id: "familie", name: "Familie", farbe: "#a78bfa", flaeche: "var(--p-familie)" },
  { id: "geburtstage", name: "Geburtstage", farbe: GEBURTSTAG_FARBE, flaeche: "var(--p-geb)" },
  { id: "abfall", name: "Abfall", farbe: "#8a8884", flaeche: "var(--p-ohne)" },
  { id: "allgemein", name: "Allgemein", farbe: "#9a9a9a", flaeche: "var(--p-ohne)" },
];
// Feste Kalender und je Kind einer (C189), hinter „Kinder“ einsortiert
function alleKalender(d = S.daten) {
  const i = KALENDER.findIndex((k) => k.id === "kinder") + 1;
  return [...KALENDER.slice(0, i), ...kinder(d).map((k) => ({ id: "kind:" + k.name, name: k.name, farbe: KIND_FARBEN[kindNr(k) - 1][0], flaeche: `var(--p-k${kindNr(k)})` })), ...KALENDER.slice(i)];
}
function kalenderVon(x, d = S.daten) {
  if (istGeburtstag(x)) return "geburtstage";
  if (/^m(ü|ue)ll$|^abfall/i.test(x?.bereich || "")) return "abfall";
  return { "Peter": "peter", "Jana": "jana", "Peter & Jana": "gemeinsam", "Kinder": "kinder", "Familie": "familie" }[x?.person] || (kindVon(x?.person, d) ? "kind:" + x.person : "allgemein");
}
// Nur Einträge eines Kalenders (ohne Kalender-Id: alle)
function kalenderDaten(d, id) {
  if (!id) return d;
  const p = (x) => kalenderVon(x, d) === id;
  return { ...d, termine: (d.termine || []).filter(p), aufgaben: (d.aufgaben || []).filter(p) };
}
function kalenderAnzahl(d, id) {
  const k = kalenderDaten(d, id);
  return k.termine.length + k.aufgaben.filter((a) => !a.erledigt && a.faellig).length;
}
const kalenderDateiname = (k) => "Rueb " + k.name.replace(/&/g, "und").replace(/[\\/:*?"<>|]/g, "");

/* ---------- Export: .ics ---------- */
function icsText(d, kalId) {
  const roh = d;
  const kal = alleKalender(roh).find((k) => k.id === kalId);
  d = kalenderDaten(d, kalId);
  const e = (s) => String(s ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
  const falten = (z) => { const b = new TextEncoder(); let aus = "", zeile = ""; for (const ch of z) { if (b.encode(zeile + ch).length > 74) { aus += zeile + "\r\n "; zeile = ""; } zeile += ch; } return aus + zeile; };
  const tag = (iso) => iso.replace(/-/g, "");
  const rrule = (r) => (!r ? null : r.einheit === "werktag" ? "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR" : `RRULE:FREQ=${{ tag: "DAILY", woche: "WEEKLY", monat: "MONTHLY", jahr: "YEARLY" }[r.einheit]};INTERVAL=${r.intervall || 1}`);
  // Ende und ausgefallene Tage einer Serie (C189)
  const regel = (x, start) => { const r = rrule(x.rhythmus); if (!r) return []; const uhr = x.zeit ? `T${x.zeit.replace(":", "")}00` : "";
    return [r + (x.rhythmus.bis ? `;UNTIL=${x.zeit ? new Date(`${x.rhythmus.bis}T23:59:00`).toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z" : tag(x.rhythmus.bis)}` : ""), ...(x.rhythmus.ohne || []).filter((o) => o >= start).map((o) => (uhr ? `EXDATE;TZID=Europe/Berlin:${tag(o)}${uhr}` : `EXDATE;VALUE=DATE:${tag(o)}`))]; };
  const stempel = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const z = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Rueb Verwaltung//Kalender//DE", "CALSCALE:GREGORIAN", `X-WR-CALNAME:${kal ? "Rüb – " + kal.name : "Rüb Kalender"}`, "X-WR-TIMEZONE:Europe/Berlin", ...(kal ? [`X-APPLE-CALENDAR-COLOR:${kal.farbe}`] : []),
    "BEGIN:VTIMEZONE", "TZID:Europe/Berlin",
    "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "TZNAME:CEST", "DTSTART:19700329T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
    "BEGIN:STANDARD", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "TZNAME:CET", "DTSTART:19701025T030000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
    "END:VTIMEZONE"];
  for (const t of d.termine) {
    const ende = t.ende && t.ende > t.datum ? t.ende : t.datum;
    z.push("BEGIN:VEVENT", `UID:${t.id}@rueb-kalender`, `DTSTAMP:${stempel}`, `SUMMARY:${e(t.titel)}`);
    if (t.zeit) {
      z.push(`DTSTART;TZID=Europe/Berlin:${tag(t.datum)}T${t.zeit.replace(":", "")}00`, `DTEND;TZID=Europe/Berlin:${tag(ende)}T${(t.zeitEnde || t.zeit).replace(":", "")}00`);
    } else z.push(`DTSTART;VALUE=DATE:${tag(t.datum)}`, `DTEND;VALUE=DATE:${tag(plusTage(ende, 1))}`);
    z.push(...regel(t, t.datum));
    if (t.ort) z.push(`LOCATION:${e(t.ort)}`);
    const notiz = [t.notiz, t.person && `Person: ${t.person}`, t.bereich && `Bereich: ${t.bereich}`].filter(Boolean).join("\n");
    if (notiz) z.push(`DESCRIPTION:${e(notiz)}`);
    if (t.bereich) z.push(`CATEGORIES:${e(t.bereich)}`);
    if (istGeburtstag(t)) z.push(...gebAlarme(t, roh));
    z.push("END:VEVENT");
  }
  // Offene Aufgaben zusätzlich als ganztägige Einträge – so sieht man sie auch in Google oder Apple
  for (const a of d.aufgaben.filter((x) => !x.erledigt && x.faellig)) {
    z.push("BEGIN:VEVENT", `UID:${a.id}@rueb-aufgabe`, `DTSTAMP:${stempel}`, `SUMMARY:${e("☐ " + a.titel)}`);
    if (a.zeit) z.push(`DTSTART;TZID=Europe/Berlin:${tag(a.faellig)}T${a.zeit.replace(":", "")}00`, `DTEND;TZID=Europe/Berlin:${tag(a.faellig)}T${(a.zeitEnde || a.zeit).replace(":", "")}00`);
    else z.push(`DTSTART;VALUE=DATE:${tag(a.faellig)}`, `DTEND;VALUE=DATE:${tag(plusTage(a.faellig, 1))}`, "TRANSP:TRANSPARENT");
    z.push(`CATEGORIES:Aufgabe${a.bereich ? "," + e(a.bereich) : ""}`);
    if (a.ort) z.push(`LOCATION:${e(a.ort)}`);
    if (rrule(a.rhythmus)) z.push(rrule(a.rhythmus));
    const notiz = [a.notiz, a.person && `Person: ${a.person}`, a.bereich && `Bereich: ${a.bereich}`].filter(Boolean).join("\n");
    if (notiz) z.push(`DESCRIPTION:${e(notiz)}`);
    z.push("END:VEVENT");
  }
  z.push("END:VCALENDAR");
  return z.map(falten).join("\r\n") + "\r\n";
}

/* ---------- Export: .xlsx (ohne Vorlage, mit JSZip) ---------- */
const ERINNERN = [["", "30 Min. vorher (Standard)"], ["-1", "zur Uhrzeit"], ["15", "15 Min. vorher"], ["60", "1 Std. vorher"], ["1440", "1 Tag vorher"], ["0", "keine"]];
const erinnernText = (x) => (x.zeit ? (ERINNERN.find(([w]) => w === String(x.erinnern ?? ""))?.[1] || "") : "");
function skriptLaden(src) {
  return new Promise((ok, nein) => {
    if (document.querySelector(`script[src="${src}"]`)) return ok();
    const s = document.createElement("script");
    s.src = src; s.onload = ok; s.onerror = () => nein(new Error("Bibliothek nicht erreichbar – Internetverbindung prüfen"));
    document.head.append(s);
  });
}
async function xlsxErzeugen(blaetter) {
  if (!window.JSZip) await skriptLaden("lib/jszip.min.js");
  const x = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
  const ref = (i, r) => { let s = "", n = i + 1; while (n) { s = String.fromCharCode(65 + ((n - 1) % 26)) + s; n = Math.floor((n - 1) / 26); } return s + r; };
  const zelle = (w, typ, r, i) => {
    if (w === null || w === undefined || w === "") return "";
    if (typ === "datum" && /^\d{4}-\d{2}-\d{2}$/.test(w)) return `<c r="${ref(i, r)}" s="1"><v>${(zuDatum(w) - Date.UTC(1899, 11, 30)) / 864e5}</v></c>`;
    if (typ === "zahl" && w !== "") return `<c r="${ref(i, r)}"><v>${+w}</v></c>`;
    return `<c r="${ref(i, r)}" t="inlineStr"><is><t xml:space="preserve">${x(w)}</t></is></c>`;
  };
  const zip = new JSZip();
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${blaetter.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`);
  zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  zip.file("xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${blaetter.map((b, i) => `<sheet name="${x(b.name)}" sheetId="${i + 1}"${b.versteckt ? ' state="hidden"' : ""} r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`);
  zip.file("xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${blaetter.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${blaetter.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  zip.file("xl/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd.mm.yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE7E6E6"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`);
  blaetter.forEach((b, i) => {
    const kopf = `<row r="1">${b.spalten.map((s, j) => `<c r="${ref(j, 1)}" s="2" t="inlineStr"><is><t>${x(s.titel)}</t></is></c>`).join("")}</row>`;
    const zeilen = b.zeilen.map((z, r) => `<row r="${r + 2}">${z.map((w, j) => zelle(w, b.spalten[j].typ, r + 2, j)).join("")}</row>`).join("");
    const breiten = `<cols>${b.spalten.map((s, j) => `<col min="${j + 1}" max="${j + 1}" width="${s.breite || 14}" customWidth="1"/>`).join("")}</cols>`;
    const filter = b.zeilen.length ? `<autoFilter ref="A1:${ref(b.spalten.length - 1, b.zeilen.length + 1)}"/>` : "";
    zip.file(`xl/worksheets/sheet${i + 1}.xml`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${breiten}<sheetData>${kopf}${zeilen}</sheetData>${filter}</worksheet>`);
  });
  return zip.generateAsync({ type: "uint8array" });
}
function exportBlaetter(d) {
  const sp = (titel, breite, typ = "text") => ({ titel, breite, typ });
  const offen = d.aufgaben.filter((a) => !a.erledigt).sort((a, b) => (a.faellig || "9999").localeCompare(b.faellig || "9999"));
  const fertig = d.aufgaben.filter((a) => a.erledigt);
  const aufgabeZeile = (a) => [a.titel, a.faellig, a.person, a.bereich, rhythmusText(a.rhythmus), a.rhythmus?.einheit || "", a.rhythmus ? a.rhythmus.intervall || 1 : "", a.notiz, a.erledigt || "", a.id, a.zeit || "", a.zeitEnde || "", a.ort || "", erinnernText(a), a.anleitung || ""];
  const aufgabeSpalten = [sp("Titel", 50), sp("Fällig", 12, "datum"), sp("Person", 12), sp("Bereich", 18), sp("Wiederholung", 16), sp("Einheit", 9), sp("Intervall", 9, "zahl"), sp("Notiz", 40), sp("Erledigt am", 12, "datum"), sp("ID", 16), sp("Von", 8), sp("Bis", 8), sp("Ort", 24), sp("Erinnerung", 14), sp("Anleitung", 60)];
  // C131: Archiv – nur lesen; Wiederherstellen geht in der App
  const unterlage = (b) => (b ? `${b.art === "mail" ? "Mail" : "Datei"}: ${b.name || b.titel || ""}${b.ordner ? " (" + b.ordner + ")" : ""}` : "");
  const archiv = [...(d.archiv || [])].sort((a, b) => String(b.am).localeCompare(String(a.am))).map((e) => {
    const x = e.eintrag || {}, istA = e.art !== "termin";
    return [istA ? "Aufgabe" : "Termin", e.grund === "erledigt" ? "Erledigt" : "Archiviert", String(e.am || "").slice(0, 10), String(e.am || "").slice(11, 16), e.wer || "", x.titel || "",
      (istA ? x.faellig : x.datum) || "", x.person || "", x.bereich || "", rhythmusText(x.rhythmus), x.rhythmus?.einheit || "", x.rhythmus ? x.rhythmus.intervall || 1 : "",
      x.notiz || "", x.anleitung || "", x.ort || "", unterlage(x.bezug), e.zurueck ? String(e.zurueck.am).slice(0, 10) : "", e.ref || "", e.id];
  });
  return [
    { name: "Aufgaben", spalten: aufgabeSpalten, zeilen: [...offen, ...fertig].map(aufgabeZeile) },
    { name: "Termine", spalten: [sp("Titel", 40), sp("Datum", 12, "datum"), sp("Von", 8), sp("Bis", 8), sp("Ende", 12, "datum"), sp("Wiederholung", 16), sp("Ort", 24), sp("Person", 12), sp("Bereich", 18), sp("Notiz", 40), sp("ID", 16), sp("Erinnerung", 14), sp("Anleitung", 60)],
      zeilen: [...d.termine].sort((a, b) => a.datum.localeCompare(b.datum)).map((t) => [t.titel, t.datum, t.zeit || "", t.zeitEnde || "", t.ende || "", rhythmusText(t.rhythmus), t.ort, t.person, t.bereich, t.notiz, t.id, erinnernText(t), t.anleitung || ""]) },
    { name: "Erledigt (Verlauf)", spalten: [sp("Titel", 50), sp("War fällig", 12, "datum"), sp("Erledigt am", 12, "datum"), sp("Von", 16)],
      zeilen: [...(d.verlauf || [])].reverse().map((v) => [v.titel, v.faellig, v.am, v.wer || ""]) },
    { name: "Archiv", spalten: [sp("Art", 9), sp("Grund", 11), sp("Am", 12, "datum"), sp("Uhrzeit", 8), sp("Wer", 10), sp("Titel", 50), sp("Fällig/Datum", 12, "datum"), sp("Person", 12), sp("Bereich", 18),
      sp("Wiederholung", 16), sp("Einheit", 9), sp("Intervall", 9, "zahl"), sp("Notiz", 40), sp("Anleitung", 60), sp("Ort", 24), sp("Unterlage", 40), sp("Wiederhergestellt", 12, "datum"), sp("ID", 16), sp("Archiv-ID", 16)],
      zeilen: archiv },
  ];
}
const XLSX_TYP = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ICS_TYP = "text/calendar";

/* ---------- Export ins OneDrive: „aktuell“ nach jeder Änderung, Archiv einmal pro Monat ---------- */
async function exportSchreiben(archiv = false, erzwingen = false) {
  await frischAbwarten();
  const d = S.daten, monat = heute().slice(0, 7);
  const ics = icsText(d), xlsx = await xlsxErzeugen(typeof excelBlaetterMitAbdruck === "function" ? excelBlaetterMitAbdruck(d) : exportBlaetter(d));
  await OD.ordnerSicher(archiv ? CFG.archiv : CFG.export);
  if (archiv) {
    await OD.dateiSchreiben(`${CFG.archiv}/${monat} Kalender.ics`, ics, ICS_TYP);
    await OD.dateiSchreiben(`${CFG.archiv}/${monat} Aufgaben.xlsx`, xlsx, XLSX_TYP);
  }
  await OD.dateiSchreiben(`${CFG.export}/Kalender aktuell.ics`, ics, ICS_TYP);
  // C109: Wurde in der Excel gearbeitet, nicht überschreiben – erst Änderungen zeigen
  if (erzwingen || typeof excelDarfSchreiben !== "function" || await excelDarfSchreiben()) {
    const erg = await OD.dateiSchreiben(`${CFG.export}/Aufgaben aktuell.xlsx`, xlsx, XLSX_TYP);
    if (erg?.eTag) LS.set("excelEtag", erg.eTag);
    S.excel = null;
  } else if (typeof excelGefunden === "function") excelGefunden();
  // Jeder Kalender auch einzeln (C92) – unabhängig von der App auf jedem Gerät importierbar
  await OD.ordnerSicher(`${CFG.export}/Einzelne Kalender`);
  for (const kal of alleKalender(d)) await OD.dateiSchreiben(`${CFG.export}/Einzelne Kalender/${kalenderDateiname(kal)}.ics`, icsText(d, kal.id), ICS_TYP);
  await cockpitSchreiben().catch((e) => console.warn("Cockpit", e));
  return { ics, xlsx };
}

/* ---------- Erinnerung (für Push über Power Automate) ----------
   Einträge mit Uhrzeit: Standard 30 Minuten vorher. erinnern = 0 heißt keine Erinnerung. */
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

/* ---------- Abfallkalender (C11) ----------
   Liest eine .ics-Datei des Abfuhrkalenders. Pro Abfuhrtag entsteht eine Aufgabe am Vorabend,
   19 Uhr, Erinnerung zur Uhrzeit, für Peter & Jana. Mehrere Tonnen am selben Tag = eine Aufgabe. */
const MUELL_ZEIT = "19:00";
function abfallAusIcs(text) {
  const roh = String(text).replace(/\r?\n[ \t]/g, "");
  const ent = (v) => v.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim();
  const tage = new Map();
  for (const block of roh.split("BEGIN:VEVENT").slice(1)) {
    const feld = (n) => { const m = new RegExp("^" + n + "(?:;[^:\\r\\n]*)?:(.*)$", "m").exec(block); return m ? m[1].trim() : ""; };
    const start = /(\d{4})(\d{2})(\d{2})/.exec(feld("DTSTART"));
    const titel = ent(feld("SUMMARY"));
    if (!start || !titel) continue;
    const tag = `${start[1]}-${start[2]}-${start[3]}`;
    if (!tage.has(tag)) tage.set(tag, []);
    if (!tage.get(tag).includes(titel)) tage.get(tag).push(titel);
  }
  return [...tage].sort(([a], [b]) => a.localeCompare(b)).map(([tag, arten]) => ({
    id: "abfall-" + tag, titel: arten.join(" + ") + " rausstellen", faellig: plusTage(tag, -1), zeit: MUELL_ZEIT, zeitEnde: "",
    erinnern: -1, person: "Peter & Jana", bereich: "Müll", notiz: "Abfuhr am " + tag.split("-").reverse().join(".") + " (Abfallkalender)",
    erledigt: null, quelle: "abfallkalender", abfuhr: tag }));
}

/* ---------- Cockpit-Übergabe (Format „rueb-cockpit“ 1, siehe README) ---------- */
const COCKPIT_TAGE = 14;
function cockpitDaten(d = S.daten) {
  const h = heute(), bis = plusTage(h, COCKPIT_TAGE), e = [];
  for (const a of d.aufgaben) {
    if (a.erledigt || !a.faellig || a.faellig > bis) continue;
    e.push({ id: a.id, art: "aufgabe", titel: kindVon(a.person, d) ? `${a.person}: ${a.titel}` : a.titel, datum: a.faellig, zeit: a.zeit || undefined, ort: a.ort || undefined, erinnerung: erinnerungIso(a.faellig, a.zeit, a.erinnern),
      person: kindVon(a.person, d) ? "Kinder" : a.person || "", bereich: a.bereich || "", farbe: eintragFarbe(a), ueberfaellig: a.faellig < h, wiederkehrend: !!a.rhythmus });
  }
  for (const t of d.termine) for (const v of vorkommen(t, h, bis)) {
    e.push({ id: t.id + "@" + v.start, art: "termin", titel: kindVon(t.person, d) && !istGeburtstag(t) ? `${t.person}: ${t.titel}` : t.titel, datum: v.start, bis: v.ende !== v.start ? v.ende : undefined, zeit: t.zeit || undefined, ort: t.ort || undefined, erinnerung: erinnerungIso(v.start, t.zeit, t.erinnern), person: kindVon(t.person, d) ? "Kinder" : t.person || "", bereich: t.bereich || "", farbe: eintragFarbe(t), ueberfaellig: false });
  }
  for (const w of S.wv || []) if (w.datum <= bis) e.push({ id: w.id, art: "aufgabe", titel: "Wiedervorlage: " + w.titel, datum: w.datum, person: w.person, bereich: "Wiedervorlage", link: w.link, farbe: eintragFarbe(w), ueberfaellig: w.datum < h });
  for (const f of feiertageZwischen(h, bis)) e.push({ id: f.id, art: "termin", titel: f.titel, datum: f.datum, bereich: "Feiertag", farbe: "#8a8884", ueberfaellig: false });
  for (const [start, ende, titel] of FERIEN_LISTE) if (start >= h && start <= bis) e.push({ id: "ferien:" + start, art: "termin", titel: start === ende ? `Schulfrei: ${titel}` : `${titel} beginnen`, datum: start, bis: ende !== start ? ende : undefined, bereich: "Schulferien", farbe: "#8a8884", ueberfaellig: false });
  for (const j of jahresdaten(d, h)) if (j.faellig) e.push({ id: "jahresdaten:" + j.id, art: "hinweis", titel: `Jahresdaten erneuern: ${j.titel}`, datum: h, bereich: "Jahresdaten", link: "https://rueb-verwaltung.github.io/kalender/#mehr", ueberfaellig: false });
  e.sort((a, b) => (a.datum + (a.zeit || "")).localeCompare(b.datum + (b.zeit || "")));
  return { format: "rueb-cockpit", version: 1, modul: "kalender", name: "Kalender", link: "https://rueb-verwaltung.github.io/kalender/", stand: new Date().toISOString(), tage: COCKPIT_TAGE,
    zaehler: { ueberfaellig: e.filter((x) => x.ueberfaellig).length, heute: e.filter((x) => x.datum === h).length }, eintraege: e,
    // Offene Zurufe (C43/C56) für die Pinnwand der Startseite, auch ohne Datum
    zurufe: d.aufgaben.filter((a) => a.zuruf && !a.erledigt).map((a) => ({ id: a.id, titel: a.titel, an: a.person || "", von: a.von || "", datum: a.faellig || undefined, angelegt: a.angelegt })) };
}
async function cockpitSchreiben() {
  if (!CFG.cockpit) return;
  const c = cockpitDaten();
  await OD.ordnerSicher(CFG.cockpit.split("/").slice(0, -1).join("/"));
  await OD.dateiSchreiben(CFG.cockpit, JSON.stringify(c, null, 1), "application/json");
  await erinnerungenPlanen(c).catch((e) => console.warn("Push-Plan", e));
}
/* Beginn mitgeben: Ist die Erinnerungszeit beim Anlegen schon vorbei, erinnert der Push-Dienst sofort */
function beginnIso(e) { const d = new Date(`${e.datum}T${e.zeit}:00`); return isNaN(d) ? undefined : d.toISOString(); }
/* Kennung der Erinnerung für die Schalter des Empfängers (C174, Liste in /push.js) */
const erinnerungArt = (e) => "erinnerung." + (e.art === "aufgabe" ? (e.bereich === "Müll" ? "muell" : "aufgabe") : istGeburtstag(e) ? "geburtstag" : "termin");
/* Erinnerungen für den Push-Dienst (C79): an die Person des Eintrags, sonst an beide */
function pushPlan(c = cockpitDaten()) {
  const plan = c.eintraege.filter((e) => e.erinnerung).map((e) => ({ id: e.id, zeit: e.erinnerung, beginn: beginnIso(e), art: erinnerungArt(e),
    titel: [e.zeit, e.titel, e.ort].filter(Boolean).join(" · "), text: e.art === "aufgabe" ? "Aufgabe" : "Termin",
    an: ["Peter", "Jana"].includes(e.person) ? [e.person] : ["Peter", "Jana"], link: "https://rueb-verwaltung.github.io/kalender/" + (e.art === "aufgabe" ? "#aufgabe=" + encodeURIComponent(e.id) : "") }));
  return plan.concat(gebPush());
}
/* Geburtstage der nächsten 3 Wochen: je gewählter Vorlauf eine Mitteilung um 9 Uhr an beide */
function gebPush(d = S.daten, jetzt = new Date()) {
  const h = heute(), bis = plusTage(h, 21), aus = [];
  for (const t of d?.termine || []) {
    if (!istGeburtstag(t)) continue;
    for (const v of vorkommen(t, h, bis)) for (const n of gebErinnern(d)) {
      const zeit = new Date(`${plusTage(v.start, -n)}T${String(GEB_UHR).padStart(2, "0")}:00:00`);
      if (zeit <= jetzt) continue;
      aus.push({ id: `geb:${t.id}@${v.start}:${n}`, zeit: zeit.toISOString().slice(0, 19) + "Z", titel: n === 0 ? `Heute: ${t.titel}` : n === 1 ? `Morgen: ${t.titel}` : `In ${n} Tagen: ${t.titel}`,
        text: "Geburtstag", art: "erinnerung.geburtstag", an: ["Peter", "Jana"], link: "https://rueb-verwaltung.github.io/kalender/" });
    }
  }
  return aus;
}
async function erinnerungenPlanen(c) {
  if (!window.RB_PUSH?.konfiguriert()) return;
  const plan = pushPlan(c), text = JSON.stringify(plan);
  if (text === planZuletzt.text && Date.now() - planZuletzt.zeit < 10 * 60e3) return;   // eben erst gemeldet
  await RB_PUSH.planen(await AUTH.token(), plan);
  planZuletzt = { text, zeit: Date.now() };
}
let planZuletzt = { text: "", zeit: 0 }, planTimer = null;
let exportTimer = null;
function exportBald() {
  // Erinnerungen zuerst und sofort, nicht erst nach allen Dateien: Das Handy wird nach dem Sichern oft gleich weggelegt
  clearTimeout(planTimer);
  planTimer = setTimeout(() => erinnerungenPlanen(cockpitDaten()).catch((e) => console.warn("Push-Plan", e)), 200);
  clearTimeout(exportTimer);
  exportTimer = setTimeout(() => exportSchreiben(false).then(() => LS.set("exportAktuell", new Date().toISOString())).catch((e) => console.warn("Export", e)), 4000);
}
async function monatsExportFaellig() {
  const monat = heute().slice(0, 7);
  if (S.daten.export?.monat === monat) return false;
  await exportSchreiben(true);
  await speichern((d) => { d.export = { monat, zeit: new Date().toISOString() }; });
  return true;
}


/* ---------- Schnelleingabe: ein Satz → Eintrag (läuft nur im Gerät, ohne KI-Dienst) ----------
   Beispiele: „Morgen 10 Uhr Zahnarzt für Jana“, „Freitag 15:30 bis 16 Uhr Elterngespräch“,
   „jeden Montag Müll rausstellen“, „am 3. Januar Geburtstag Oma“, „in 2 Wochen TÜV Audi“. */
const ZAHLWORT = { ein: 1, eins: 1, eine: 1, einen: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12 };
const WOCHENTAGE = ["sonntag", "montag", "dienstag", "mittwoch", "donnerstag", "freitag", "samstag"];
const MONATSNAMEN = ["januar", "februar", "märz", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "dezember"];
function schnellLesen(text, h = heute()) {
  const aus = { titel: "", datum: "", zeit: "", zeitEnde: "", person: "", rhythmus: null };
  let t = " " + String(text || "").replace(/\s+/g, " ").trim() + " ";
  const weg = (re, fn) => { const m = re.exec(t); if (!m) return false; if (fn) fn(m); t = t.slice(0, m.index) + " " + t.slice(m.index + m[0].length); return true; };
  const zahl = (w) => (/^\d+$/.test(w) ? +w : ZAHLWORT[w.toLowerCase()] || 0);
  const ZW = "(\\d{1,2}|ein|eins|eine|einen|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf)";
  const hh = (n) => String(n).padStart(2, "0");
  // Füllwörter
  weg(/\s(bitte\s)?(trag(e)?\s(mir\s)?(bitte\s)?(ein|einen termin ein)|eintragen|neuer eintrag|neuer termin|neue aufgabe|erinnere mich( bitte)?( daran| an)?|denk(e)? an)\s/i);
  // Person
  weg(/\sfür\s(peter und jana|jana und peter|uns beide|beide|uns)\s/i, () => { aus.person = "Peter & Jana"; });
  weg(/\sfür\s(die\s)?(ganze\s)?familie\s/i, () => { aus.person = "Familie"; });
  weg(/\sfür\s(die\s)?kinder\s/i, () => { aus.person = "Kinder"; });
  for (const k of kinder()) weg(new RegExp("\\sfür\\s" + k.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s", "i"), () => { aus.person = k.name; });   // C189
  weg(/\sfür\s(peter|jana)\s/i, (m) => { aus.person = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(); });
  // Wiederholung
  weg(/\s(jeden werktag|werktags|werktäglich)\s/i, () => { aus.rhythmus = { einheit: "werktag", intervall: 1 }; });
  weg(/\s(jedes quartal|vierteljährlich|quartalsweise)\s/i, () => { aus.rhythmus = { einheit: "monat", intervall: 3 }; });
  weg(/\s(jedes halbjahr|halbjährlich)\s/i, () => { aus.rhythmus = { einheit: "monat", intervall: 6 }; });
  weg(/\s(jeden tag|täglich)\s/i, () => { aus.rhythmus = { einheit: "tag", intervall: 1 }; });
  weg(new RegExp(`\\salle\\s${ZW}\\s(tage|wochen|monate|jahre)\\s`, "i"), (m) => { aus.rhythmus = { einheit: { tage: "tag", wochen: "woche", monate: "monat", jahre: "jahr" }[m[2].toLowerCase()], intervall: zahl(m[1]) || 1 }; });
  weg(/\s(jede woche|wöchentlich)\s/i, () => { aus.rhythmus = { einheit: "woche", intervall: 1 }; });
  weg(/\s(jeden monat|monatlich)\s/i, () => { aus.rhythmus = { einheit: "monat", intervall: 1 }; });
  weg(/\s(jedes jahr|jährlich)\s/i, () => { aus.rhythmus = { einheit: "jahr", intervall: 1 }; });
  const naechsterWt = (i, auchHeute) => { const d = zuDatum(h).getUTCDay(); let n = (i - d + 7) % 7; if (!n && !auchHeute) n = 7; return plusTage(h, n); };
  weg(/\sjeden\s(montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)\s/i, (m) => { aus.rhythmus = { einheit: "woche", intervall: 1 }; aus.datum = naechsterWt(WOCHENTAGE.indexOf(m[1].toLowerCase()), true); });
  // Datum
  if (!aus.datum) {
    weg(/\s(heute)\s/i, () => { aus.datum = h; }) ||
    weg(/\s(übermorgen)\s/i, () => { aus.datum = plusTage(h, 2); }) ||
    weg(/\s(morgen)\s/i, () => { aus.datum = plusTage(h, 1); }) ||
    weg(new RegExp(`\\sin\\s${ZW}\\s(tag|tagen|woche|wochen|monat|monaten)\\s`, "i"), (m) => {
      const n = zahl(m[1]) || 1, e = m[2].toLowerCase();
      aus.datum = e.startsWith("tag") ? plusTage(h, n) : e.startsWith("woche") ? plusTage(h, 7 * n) : plusMonate(h, n);
    }) ||
    weg(/\s(am\s)?(\d{1,2})\.\s?(\d{1,2})\.(\s?(\d{2,4}))?\s/i, (m) => {
      const j = m[5] ? (m[5].length === 2 ? 2000 + +m[5] : +m[5]) : +h.slice(0, 4);
      let d = `${j}-${hh(m[3])}-${hh(m[2])}`; if (!m[5] && d < h) d = `${j + 1}${d.slice(4)}`; aus.datum = d;
    }) ||
    weg(new RegExp(`\\s(am\\s)?(\\d{1,2})\\.?\\s(${MONATSNAMEN.join("|")})(\\s(\\d{4}))?\\s`, "i"), (m) => {
      const j = m[5] ? +m[5] : +h.slice(0, 4);
      let d = `${j}-${hh(MONATSNAMEN.indexOf(m[3].toLowerCase()) + 1)}-${hh(m[2])}`; if (!m[5] && d < h) d = `${j + 1}${d.slice(4)}`; aus.datum = d;
    }) ||
    weg(/\s(am\s|nächsten\s|nächster\s|kommenden\s|diesen\s)?(montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)\s/i, (m) => { aus.datum = naechsterWt(WOCHENTAGE.indexOf(m[2].toLowerCase()), false); });
  }
  // Uhrzeit
  let tageszeit = "";
  weg(/\s(morgens|vormittags|mittags|nachmittags|abends|nachts)\s/i, (m) => { tageszeit = m[1].toLowerCase(); });
  const uhr = (s, m = 0) => {
    let st = zahl(s);
    if (["nachmittags", "abends", "nachts"].includes(tageszeit) && st < 12) st += 12;
    return st > 23 || m > 59 ? "" : `${hh(st)}:${hh(m)}`;
  };
  weg(new RegExp(`\\s(von\\s|um\\s|ab\\s)?(\\d{1,2})[:.](\\d{2})(\\suhr)?\\s(bis\\s(\\d{1,2})([:.](\\d{2}))?(\\suhr)?\\s)?`, "i"), (m) => { aus.zeit = uhr(m[2], +m[3]); if (m[6]) aus.zeitEnde = uhr(m[6], +(m[8] || 0)); }) ||
  weg(new RegExp(`\\s(von|um)\\s${ZW}\\sbis\\s${ZW}(\\suhr)?\\s`, "i"), (m) => { aus.zeit = uhr(m[2]); aus.zeitEnde = uhr(m[3]); }) ||
  weg(new RegExp(`\\s(von\\s|um\\s|ab\\s)?${ZW}\\suhr(\\s(\\d{1,2}))?\\s(bis\\s${ZW}(\\suhr)?(\\s(\\d{1,2}))?\\s)?`, "i"), (m) => { aus.zeit = uhr(m[2], +(m[4] || 0)); if (m[6]) aus.zeitEnde = uhr(m[6], +(m[9] || 0)); }) ||
  weg(new RegExp(`\\sum\\s${ZW}\\s`, "i"), (m) => { aus.zeit = uhr(m[1]); }) ||
  weg(new RegExp(`\\s(um\\s)?halb\\s${ZW}\\s`, "i"), (m) => { let st = (zahl(m[2]) || 1) - 1; if (st < 7 && tageszeit !== "morgens") st += 12; aus.zeit = `${hh(st)}:30`; });
  if (aus.zeitEnde && aus.zeit && aus.zeitEnde < aus.zeit && +aus.zeitEnde.slice(0, 2) < 12) aus.zeitEnde = `${hh(+aus.zeitEnde.slice(0, 2) + 12)}${aus.zeitEnde.slice(2)}`;
  // Titel: Rest, ohne lose Verbindungswörter am Rand
  let rest = t.replace(/\s+/g, " ").trim().replace(/^(am|um|an|ein|einen|den|der|die|das|und|,|-)\s+/i, "").replace(/\s+(am|um|an|und|,|-)$/i, "").trim();
  rest = rest.replace(/[.!?]+$/, "");
  aus.titel = rest ? rest[0].toUpperCase() + rest.slice(1) : "";
  return aus;
}
