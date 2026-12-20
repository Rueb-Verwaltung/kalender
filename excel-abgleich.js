/* Excel ↔ App in beide Richtungen (C109, Pilot Kalender)
   Die App schreibt „Aufgaben aktuell.xlsx“ wie bisher. Neu:
   1. Im versteckten Blatt „_App“ steht ein Fingerabdruck des Inhalts, den die App zuletzt geschrieben hat.
   2. Vor jedem Überschreiben und beim Öffnen liest die App die Excel. Weicht der Inhalt vom Fingerabdruck ab,
      hat jemand in Excel gearbeitet: Die Datei wird NICHT überschrieben, die Änderungen erscheinen als Vorschlag.
   3. Übernommen wird erst nach Bestätigung. Zeilen ohne ID = neue Einträge. In Excel gelöschte Zeilen werden nur
      archiviert (C131: nie gelöscht), wenn man das ausdrücklich ankreuzt (sonst bleiben sie und stehen beim nächsten Export wieder drin).
   Abspaltbar: braucht nur xlsxLesen, xlsxErzeugen, exportBlaetter, speichern, OD. */
const EXCEL_DATEI = () => `${CFG.export}/Aufgaben aktuell.xlsx`;
const A_FELDER = ["titel", "faellig", "person", "bereich", "notiz", "erledigt", "zeit", "zeitEnde", "ort", "einheit", "intervall", "anleitung"];
const T_FELDER = ["titel", "datum", "zeit", "zeitEnde", "ende", "ort", "person", "bereich", "notiz", "anleitung"];
const FELD_NAME = { titel: "Titel", faellig: "Fällig", person: "Person", bereich: "Bereich", notiz: "Notiz", erledigt: "Erledigt am", zeit: "Von", zeitEnde: "Bis", ort: "Ort", einheit: "Wiederholung", intervall: "Intervall", datum: "Datum", ende: "Ende", anleitung: "Anleitung" };

// Uhrzeit aus Excel: „9:00“, „09:00“ oder Bruchteil eines Tages (0,375)
function uhrAusZelle(w) {
  if (w === "" || w == null) return "";
  if (typeof w === "number") { const min = Math.round((w % 1) * 1440); return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`; }
  const m = /^(\d{1,2})[:.](\d{2})/.exec(String(w).trim()); return m ? `${m[1].padStart(2, "0")}:${m[2]}` : "";
}
const txt = (w) => (w == null ? "" : String(w).trim());
// Zeilen beider Blätter → vergleichbare Einträge (gleiche Form wie aus den App-Daten)
function excelAufgabe(z) {
  return { id: txt(z.ID), titel: txt(z.Titel), faellig: datumAusZelle(z["Fällig"]), person: txt(z.Person), bereich: txt(z.Bereich), notiz: txt(z.Notiz),
    erledigt: datumAusZelle(z["Erledigt am"]), zeit: uhrAusZelle(z.Von), zeitEnde: uhrAusZelle(z.Bis), ort: txt(z.Ort), einheit: txt(z.Einheit), intervall: z.Einheit ? String(+z.Intervall || 1) : "", anleitung: txt(z.Anleitung) };
}
function excelTermin(z) {
  return { id: txt(z.ID), titel: txt(z.Titel), datum: datumAusZelle(z.Datum), zeit: uhrAusZelle(z.Von), zeitEnde: uhrAusZelle(z.Bis), ende: datumAusZelle(z.Ende),
    ort: txt(z.Ort), person: txt(z.Person), bereich: txt(z.Bereich), notiz: txt(z.Notiz), anleitung: txt(z.Anleitung) };
}
function appAufgabe(a) {
  return { id: a.id, titel: txt(a.titel), faellig: a.faellig || "", person: txt(a.person), bereich: txt(a.bereich), notiz: txt(a.notiz), erledigt: a.erledigt ? String(a.erledigt).slice(0, 10) : "",
    zeit: a.zeit || "", zeitEnde: a.zeitEnde || "", ort: txt(a.ort), einheit: a.rhythmus?.einheit || "", intervall: a.rhythmus ? String(a.rhythmus.intervall || 1) : "", anleitung: txt(a.anleitung) };
}
function appTermin(t) {
  return { id: t.id, titel: txt(t.titel), datum: t.datum || "", zeit: t.zeit || "", zeitEnde: t.zeitEnde || "", ende: t.ende || "", ort: txt(t.ort), person: txt(t.person), bereich: txt(t.bereich), notiz: txt(t.notiz), anleitung: txt(t.anleitung) };
}
// Fingerabdruck (unabhängig davon, wie Excel Zahlen, Daten und Texte speichert)
function fingerabdruck(aufg, term) {
  const s = JSON.stringify([aufg.map((a) => A_FELDER.map((f) => a[f]).concat(a.id)).sort(), term.map((t) => T_FELDER.map((f) => t[f]).concat(t.id)).sort()]);
  let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16);
}
const appFingerabdruck = (d) => fingerabdruck(d.aufgaben.map(appAufgabe), d.termine.map(appTermin));

async function excelLesenAbgleich(buffer) {
  const aufg = (await xlsxLesen(buffer, "Aufgaben")).map(excelAufgabe).filter((a) => a.titel || a.id);
  const term = (await xlsxLesen(buffer, "Termine")).map(excelTermin).filter((t) => t.titel || t.id);
  let gespeichert = "";
  try { const app = await xlsxLesen(buffer, "_App"); gespeichert = txt(app[0]?.Fingerabdruck); } catch {}
  return { aufg, term, gespeichert, aktuell: fingerabdruck(aufg, term) };
}
// Unterschiede Excel → App
function excelDiff(d, x) {
  const aenderungen = [];
  const vergleiche = (art, liste, appListe, felder, zuApp) => {
    const nachId = new Map(appListe.map((e) => [e.id, e])), gesehen = new Set();
    for (const e of liste) {
      const alt = e.id && nachId.get(e.id);
      if (alt) {
        gesehen.add(e.id);
        const a = zuApp(alt), felderNeu = felder.filter((f) => (e[f] || "") !== (a[f] || ""));
        if (felderNeu.length) aenderungen.push({ art, typ: "geaendert", id: e.id, titel: e.titel || a.titel, felder: felderNeu.map((f) => ({ f, alt: a[f] || "", neu: e[f] || "" })), neu: e, an: true });
      } else if (e.titel) aenderungen.push({ art, typ: "neu", id: e.id || "", titel: e.titel, neu: e, an: true });
    }
    for (const a of appListe) if (!gesehen.has(a.id) && !(art === "aufgabe" && a.erledigt)) aenderungen.push({ art, typ: "fehlt", id: a.id, titel: a.titel, an: false });
  };
  vergleiche("aufgabe", x.aufg, d.aufgaben, A_FELDER, appAufgabe);
  vergleiche("termin", x.term, d.termine, T_FELDER, appTermin);
  return aenderungen;
}
// Änderungen in die App-Daten übernehmen (im Mutator von speichern)
function excelAnwenden(d, liste) {
  for (const c of liste.filter((x) => x.an)) {
    const sammlung = c.art === "aufgabe" ? d.aufgaben : d.termine;
    if (c.typ === "fehlt") {   // C131: nicht löschen, sondern archivieren
      const i = sammlung.findIndex((e) => e.id === c.id);
      if (i >= 0) { (d.archiv = d.archiv || []).push({ id: uid(), ref: c.id, art: c.art, grund: "archiviert", am: new Date().toISOString(), wer: "Excel", eintrag: JSON.parse(JSON.stringify(sammlung[i])) }); sammlung.splice(i, 1); }
      continue;
    }
    const e = c.neu;
    if (c.art === "aufgabe") {
      const werte = { titel: e.titel, faellig: e.faellig, person: e.person, bereich: e.bereich, notiz: e.notiz, erledigt: e.erledigt || null, zeit: e.zeit, zeitEnde: e.zeitEnde, ort: e.ort, anleitung: e.anleitung,
        rhythmus: e.einheit ? { einheit: e.einheit, intervall: +e.intervall || 1 } : null };
      if (c.typ === "neu") sammlung.push({ id: uid(), angelegt: new Date().toISOString(), von: "Excel", ...werte });
      else Object.assign(sammlung.find((a) => a.id === c.id), werte);
    } else {
      const werte = { titel: e.titel, datum: e.datum, zeit: e.zeit, zeitEnde: e.zeitEnde, ende: e.ende, ort: e.ort, person: e.person, bereich: e.bereich, notiz: e.notiz, anleitung: e.anleitung };
      if (c.typ === "neu") sammlung.push({ id: uid(), angelegt: new Date().toISOString(), von: "Excel", rhythmus: null, ...werte });
      else Object.assign(sammlung.find((t) => t.id === c.id), werte);
    }
  }
}
/* Prüfen: Wurde die Excel seit dem letzten Schreiben der App von Hand geändert?
   Ergebnis: null (keine Datei / unverändert) oder Liste der Änderungen. Merkt sich die Lage in S.excel. */
async function excelPruefen() {
  let meta;
  try { meta = await OD.element(EXCEL_DATEI()); } catch { return null; }
  if (!meta?.file) return null;
  if (LS.get("excelEtag") === meta.eTag) return (S.excel = null);   // zuletzt von diesem Gerät geschrieben
  const url = (await graph(`${pfadUrl(EXCEL_DATEI())}?select=id,@microsoft.graph.downloadUrl`))["@microsoft.graph.downloadUrl"];
  const x = await excelLesenAbgleich(await (await fetch(url)).arrayBuffer());
  if (!x.gespeichert || x.aktuell === x.gespeichert) { LS.set("excelEtag", meta.eTag); return (S.excel = null); }   // von der App (anderes Gerät) geschrieben
  const liste = excelDiff(S.daten, x);
  S.excel = liste.length ? { liste, etag: meta.eTag } : null;
  return S.excel;
}
// Vor dem Überschreiben: nie Excel-Arbeit zerstören
async function excelDarfSchreiben() {
  try { return !(await excelPruefen()); } catch (e) { console.warn("Excel-Abgleich", e); return true; }
}
function excelBlaetterMitAbdruck(d) {
  return exportBlaetter(d).concat({ name: "_App", versteckt: true, spalten: [{ titel: "Fingerabdruck", breite: 20, typ: "text" }, { titel: "Hinweis", breite: 60, typ: "text" }],
    zeilen: [[appFingerabdruck(d), "Nicht ändern: Damit erkennt die App, ob in Excel gearbeitet wurde."]] });
}
