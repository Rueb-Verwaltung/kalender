/* Kalender übernehmen (C189): .ics (Google, iCloud, Outlook), .zip (Google-Export) und .vcf (Geburtstage aus Kontakten).
   Einmaliger Umzug: Die App liest die Dateien auf dem Gerät, zeigt je Kalender eine Zuordnung und schreibt erst nach „Übernehmen“.
   Erneuter Import legt nichts doppelt an (feste Id aus der UID des Termins, dazu Abgleich über Titel, Tag und Uhrzeit).
   Neue, optionale Felder: termin.quelle = "import", termin.importiert = Zeitstempel des Imports,
   rhythmus.bis (letzter möglicher Tag) und rhythmus.ohne (ausgefallene Tage). Ältere Daten bleiben gültig. */
"use strict";

/* ---------- Datei → Termine ---------- */
const ICS_ZONEN = { "w. europe standard time": "Europe/Berlin", "central europe standard time": "Europe/Berlin", "central european standard time": "Europe/Berlin", "romance standard time": "Europe/Berlin",
  "gmt standard time": "Europe/London", "greenwich standard time": "UTC", "utc": "UTC", "gtb standard time": "Europe/Bucharest", "fle standard time": "Europe/Helsinki", "turkey standard time": "Europe/Istanbul",
  "eastern standard time": "America/New_York", "central standard time": "America/Chicago", "pacific standard time": "America/Los_Angeles" };
const HIER = "Europe/Berlin", ICS_WT = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
const icsHash = (s) => { let a = 2166136261, b = 5381; for (let i = 0; i < s.length; i++) { a = Math.imul(a ^ s.charCodeAt(i), 16777619); b = (Math.imul(b, 33) + s.charCodeAt(i)) | 0; } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };
// Text wie in der Excel gespeichert: ohne Steuerzeichen, damit der Excel-Abgleich nichts fälschlich als geändert sieht
const icsSauber = (s) => String(s ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim();
const icsText2 = (s) => icsSauber(String(s ?? "").replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1"));
function icsNotiz(s) {
  let t = icsText2(s);
  if (/<(br|p|a|div|span|b|ul|li|html)\b/i.test(t)) t = new DOMParser().parseFromString(t.replace(/<br\s*\/?>|<\/(p|div|li)>/gi, "\n"), "text/html").body.textContent;
  return icsSauber(t).replace(/\n{3,}/g, "\n\n").slice(0, 4000).trim();
}
const zonenFormat = {};
function inZone(ms, tz) {   // Zeitpunkt → { datum, zeit } in der Zeitzone
  const f = zonenFormat[tz] = zonenFormat[tz] || new Intl.DateTimeFormat("sv-SE", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const [datum, zeit] = f.format(new Date(ms)).split(" "); return { datum, zeit };
}
function zuMs(datum, zeit, tz) {   // Ortszeit in der Zeitzone → Zeitpunkt
  const soll = Date.parse(`${datum}T${zeit}:00Z`); let ms = soll;
  for (let i = 0; i < 2; i++) { const o = inZone(ms, tz); ms += soll - Date.parse(`${o.datum}T${o.zeit}:00Z`); }
  return ms;
}
// DTSTART & Co. → { datum, zeit, versatz }; Ganztägiges ohne Uhrzeit, alles andere in deutscher Zeit
function icsZeit(wert, param = {}) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})\d{0,2}(Z)?)?/.exec(wert || "");
  if (!m) return null;
  const datum = `${m[1]}-${m[2]}-${m[3]}`;
  if (!m[4]) return { datum, zeit: "", versatz: 0 };
  const zeit = `${m[4]}:${m[5]}`;
  let tz = m[6] ? "UTC" : (param.TZID || "").replace(/^"|"$/g, "");
  if (!tz) return { datum, zeit, versatz: 0 };
  tz = ICS_ZONEN[tz.toLowerCase()] || tz.replace(/^.*?((?:Europe|America|Asia|Africa|Australia|Atlantic|Pacific)\/.+)$/, "$1");
  let e;
  try { e = tz === HIER ? { datum, zeit } : inZone(zuMs(datum, zeit, tz), HIER); } catch { return { datum, zeit, versatz: 0, unbekannt: true }; }
  return { ...e, versatz: Math.round((zuDatum(e.datum) - zuDatum(datum)) / 864e5) };
}
function icsDauer(s) {
  const m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/.exec(s || "");
  return m ? ((+m[1] || 0) * 7 + (+m[2] || 0)) * 1440 + (+m[3] || 0) * 60 + (+m[4] || 0) : null;
}
// Alarm der Quelle → nächste Auswahl der App; ohne Alarm gilt der Standard der App
function icsErinnern(ausloeser) {
  const m = /^(-?)(P.*)$/.exec(ausloeser || ""), min = m && icsDauer(m[2]);
  if (min == null) return null;
  if (!m[1] || !min) return -1;
  return min <= 20 ? 15 : min <= 45 ? null : min <= 720 ? 60 : 1440;
}
function icsLesen(text, datei = "") {
  const zeilen = String(text).replace(/^\uFEFF/, "").replace(/\r?\n[ \t]/g, "").split(/\r?\n/), termine = [], stapel = [];
  let name = "", ev = null;
  for (const z of zeilen) {
    const m = /^([A-Za-z0-9-]+)((?:;[^:;="]+=(?:"[^"]*"|[^:;"]*)(?:,(?:"[^"]*"|[^:;"]*))*)*):(.*)$/.exec(z);
    if (!m) continue;
    const n = m[1].toUpperCase(), wert = m[3];
    if (n === "BEGIN") { stapel.push(wert.toUpperCase()); if (wert.toUpperCase() === "VEVENT") ev = { exdate: [], rdate: [] }; continue; }
    if (n === "END") { stapel.pop(); if (wert.toUpperCase() === "VEVENT" && ev) { termine.push(ev); ev = null; } continue; }
    if (n === "X-WR-CALNAME" && !ev) { name = icsText2(wert); continue; }
    if (!ev) continue;
    if (stapel[stapel.length - 1] === "VALARM") { if (n === "TRIGGER" && ev.alarm === undefined && !/RELATED=END/i.test(m[2])) ev.alarm = wert; continue; }
    if (stapel[stapel.length - 1] !== "VEVENT") continue;
    const p = Object.fromEntries([...m[2].matchAll(/;([^=]+)=("[^"]*"|[^;]*)/g)].map((x) => [x[1].toUpperCase(), x[2]]));
    if (n === "EXDATE" || n === "RDATE") for (const w of wert.split(",")) { const t = icsZeit(w, p); if (t) ev[n.toLowerCase()].push(t); }
    else if (n === "DTSTART") ev.start = icsZeit(wert, p);
    else if (n === "DTEND") ev.ende = icsZeit(wert, p);
    else if (n === "RECURRENCE-ID") ev.ersatz = icsZeit(wert, p);
    else if (["UID", "SUMMARY", "LOCATION", "DESCRIPTION", "RRULE", "STATUS", "DURATION"].includes(n)) ev[n.toLowerCase()] = wert;
  }
  return { name: name || datei.replace(/^.*\//, "").replace(/\.ics$/i, "").replace(/_[^_]*@.*$/, "") || "Kalender", datei, art: "ics", roh: termine.filter((e) => e.start) };
}
// Kontakte (.vcf): nur Einträge mit Geburtsdatum
function vcfLesen(text, datei = "") {
  const liste = [];
  for (const block of String(text).replace(/\r?\n[ \t]/g, "").split(/BEGIN:VCARD/i).slice(1)) {
    const feld = (n) => new RegExp(`^(?:item\\d+\\.)?${n}(?:;[^:\\r\\n]*)?:(.*)$`, "im").exec(block)?.[1].trim() || "";
    const b = /^(\d{4}|--)-?(\d{2})-?(\d{2})/.exec(feld("BDAY")), nn = feld("N").split(";").map(icsText2);
    const name = icsText2(feld("FN")) || [nn[1], nn[0]].filter(Boolean).join(" ");
    if (b && name) liste.push({ name, jahr: b[1] === "--" ? 0 : +b[1], tag: `${b[2]}-${b[3]}` });
  }
  return { name: "Geburtstage aus Kontakten", datei, art: "vcf", kontakte: liste.sort((a, b) => a.name.localeCompare(b.name, "de")) };
}
async function kalenderDateienLesen(dateien) {
  const aus = [], text = async (b) => { const u = new Uint8Array(b); try { return new TextDecoder("utf-8", { fatal: true }).decode(u); } catch { return new TextDecoder("windows-1252").decode(u); } };
  const eine = async (name, puffer) => {
    if (/\.vcf$/i.test(name)) aus.push(vcfLesen(await text(puffer), name));
    else if (/\.ics$/i.test(name)) aus.push(icsLesen(await text(puffer), name));
  };
  for (const f of dateien) {
    if (/\.zip$/i.test(f.name)) {
      if (!window.JSZip) await skriptLaden("lib/jszip.min.js");
      const zip = await JSZip.loadAsync(await f.arrayBuffer());
      for (const e of Object.values(zip.files)) if (!e.dir && !/__MACOSX/.test(e.name)) await eine(e.name, await e.async("arraybuffer"));
    } else await eine(f.name, await f.arrayBuffer());
  }
  return aus.filter((q) => (q.roh || q.kontakte).length);
}

/* ---------- Wiederholungen ---------- */
function regelLesen(s, versatz = 0) {
  const r = Object.fromEntries(String(s).split(";").map((x) => x.split("=")).filter((x) => x.length === 2).map(([k, v]) => [k.toUpperCase(), v.toUpperCase()]));
  const zahlen = (k) => (r[k] ? r[k].split(",").map(Number) : null);
  return { freq: r.FREQ, n: Math.max(1, +r.INTERVAL || 1), anzahl: +r.COUNT || 0, bis: r.UNTIL ? icsZeit(r.UNTIL)?.datum : "",
    tage: r.BYDAY ? r.BYDAY.split(",").map((x) => { const m = /^([+-]?\d+)?([A-Z]{2})$/.exec(x); return { nr: +(m?.[1] || 0), wt: (((ICS_WT[m?.[2]] ?? 0) + versatz) % 7 + 7) % 7 }; }) : null,
    monatstage: zahlen("BYMONTHDAY"), monate: zahlen("BYMONTH"), stelle: zahlen("BYSETPOS"), wochenstart: ICS_WT[r.WKST] ?? 1,
    fremd: ["BYWEEKNO", "BYYEARDAY", "BYHOUR", "BYMINUTE"].some((k) => r[k]) || !["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(r.FREQ) };
}
const wtVon = (iso) => zuDatum(iso).getUTCDay();
// Alle Tage einer Regel von start bis grenze (für besondere Muster und COUNT)
function regelTage(r, start, grenze) {
  const aus = [], passtMonat = (iso) => !r.monate || r.monate.includes(+iso.slice(5, 7));
  const imMonat = (j, m) => {   // m: 0–11
    const letzter = tageIm(j, m), t = (n) => zuIso(new Date(Date.UTC(j, m, n))), alle = Array.from({ length: letzter }, (_, i) => t(i + 1));
    let l = alle;
    if (r.monatstage) { const gewollt = r.monatstage.map((n) => (n < 0 ? letzter + 1 + n : n)); l = l.filter((d) => gewollt.includes(+d.slice(8))); }
    if (r.tage) l = l.filter((d) => r.tage.some((x) => { if (wtVon(d) !== x.wt) return false; if (!x.nr) return true; const tag = +d.slice(8); return x.nr > 0 ? Math.ceil(tag / 7) === x.nr : Math.ceil((letzter - tag + 1) / 7) === -x.nr; }));
    if (!r.monatstage && !r.tage) l = l.filter((d) => +d.slice(8) === +start.slice(8));
    return l;
  };
  const wochenAnfang = plusTage(start, -((wtVon(start) - r.wochenstart + 7) % 7));
  for (let i = 0; i < 20000; i++) {
    let l, beginn;
    if (r.freq === "DAILY") { beginn = plusTage(start, i * r.n); l = [beginn].filter((d) => passtMonat(d) && (!r.tage || r.tage.some((x) => x.wt === wtVon(d))) && (!r.monatstage || r.monatstage.includes(+d.slice(8)))); }
    else if (r.freq === "WEEKLY") { beginn = plusTage(wochenAnfang, 7 * r.n * i); l = Array.from({ length: 7 }, (_, k) => plusTage(beginn, k)).filter((d) => passtMonat(d) && (r.tage ? r.tage.some((x) => x.wt === wtVon(d)) : wtVon(d) === wtVon(start))); }
    else {
      const monat = +start.slice(5, 7) - 1 + (r.freq === "MONTHLY" ? i * r.n : 0), j = +start.slice(0, 4) + (r.freq === "YEARLY" ? i * r.n : 0) + Math.floor(monat / 12);
      const monate = r.freq === "MONTHLY" ? [monat % 12] : (r.monate || [+start.slice(5, 7)]).map((m) => m - 1).sort((a, b) => a - b);
      beginn = `${j}-${String(monate[0] + 1).padStart(2, "0")}-01`;
      l = monate.flatMap((m) => imMonat(j, m)).filter(passtMonat);
    }
    if (beginn > grenze) break;
    if (r.stelle) l = r.stelle.map((n) => l[n < 0 ? l.length + n : n - 1]).filter(Boolean).sort();
    for (const d of l) {
      if (d < start) continue;
      if (d > grenze || (r.bis && d > r.bis)) return aus;
      aus.push(d);
      if (r.anzahl && aus.length >= r.anzahl) return aus;
    }
  }
  return aus;
}
/* Regel → Wiederholungen der App. Mehrere Wochentage werden zu je einer Serie.
   null = Muster kennt die App nicht (z. B. „jeden 2. Dienstag im Monat“), dann entstehen Einzeltermine. */
function regelZuSerien(r, start) {
  const tag = +start.slice(8), monat = +start.slice(5, 7);
  if (r.fremd || r.stelle) return null;
  if (r.freq === "DAILY" && !r.tage && !r.monatstage && !r.monate) return [{ datum: start, rhythmus: { einheit: "tag", intervall: r.n } }];
  if (r.freq === "WEEKLY" && !r.monate && !r.monatstage) {
    const wt = [...new Set(r.tage ? r.tage.map((x) => x.wt) : [wtVon(start)])];
    if (wt.length === 5 && r.n === 1 && !wt.includes(0) && !wt.includes(6) && wt.includes(wtVon(start))) return [{ datum: start, rhythmus: { einheit: "werktag", intervall: 1 } }];
    const anfang = plusTage(start, -((wtVon(start) - r.wochenstart + 7) % 7));
    return wt.map((w) => { let d = plusTage(anfang, (w - r.wochenstart + 7) % 7); if (d < start) d = plusTage(d, 7 * r.n); return { datum: d, teil: wt.length > 1 ? "w" + w : "", rhythmus: { einheit: "woche", intervall: r.n } }; });
  }
  if (r.freq === "MONTHLY" && !r.tage && !r.monate && tag <= 28 && (!r.monatstage || (r.monatstage.length === 1 && r.monatstage[0] === tag))) return [{ datum: start, rhythmus: { einheit: "monat", intervall: r.n } }];
  if (r.freq === "YEARLY" && !r.tage && (!r.monate || (r.monate.length === 1 && r.monate[0] === monat)) && (!r.monatstage || (r.monatstage.length === 1 && r.monatstage[0] === tag))) return [{ datum: start, rhythmus: { einheit: "jahr", intervall: r.n } }];
  return null;
}
// Lange laufende Serien erst ab dem gewünschten Zeitraum beginnen lassen (Takt bleibt gleich)
function serieVorruecken(s, ab) {
  const e = s.rhythmus.einheit;
  if (s.datum >= ab || !["tag", "werktag", "woche"].includes(e)) return s;
  if (e === "werktag") { let d = ab; while ([0, 6].includes(wtVon(d))) d = plusTage(d, 1); return { ...s, datum: d }; }
  const schritt = s.rhythmus.intervall * (e === "woche" ? 7 : 1);
  return { ...s, datum: plusTage(s.datum, Math.ceil((zuDatum(ab) - zuDatum(s.datum)) / 864e5 / schritt) * schritt) };
}

/* ---------- Geburtstage ---------- */
const istGebTitel = (t) => /(^|[^\p{L}])(geburtstag|birthday)(?!\p{L})/iu.test(t || "");
const gebName = (t) => icsSauber(String(t).replace(/['’]s(?=\s+birthday)/i, "").replace(/\bhappy\b|birthday|\bgeburtstag\b|\bgeb\.(?=\s|$)|\bhat\b|\bvon\b|🎂|🎉|🎁/gi, " ").replace(/\s+/g, " ").replace(/^[\s:,–-]+|[\s:,–-]+$/g, ""));
const gebTitel = (t) => (/geburtstag/i.test(t) && !/^geburtstag$/i.test(t.trim()) && !/\b(von|hat)\b/i.test(t) ? t : `Geburtstag ${gebName(t)}`.trim());
const gebSchluessel = (titel, datum) => "geb|" + gebName(titel).toLowerCase().replace(/\(.*?\)|\d+\.?/g, " ").split(/[^\p{L}]+/u).filter(Boolean).map((w) => w.replace(/s$/, "")).sort().join(" ") + "|" + datum.slice(5);
const terminSchluessel = (t) => (istGeburtstag(t) ? gebSchluessel(t.titel, t.datum) : `${t.titel.toLowerCase().trim()}|${t.zeit || ""}|${t.rhythmus ? t.rhythmus.einheit + (t.rhythmus.intervall || 1) + (t.rhythmus.einheit === "woche" ? wtVon(t.datum) : t.rhythmus.einheit === "tag" || t.rhythmus.einheit === "werktag" ? "" : t.datum.slice(5)) : t.datum}`);

/* ---------- Plan: Was käme neu dazu? Rein rechnerisch, ändert nichts ---------- */
const IMPORT_VORAUS = 730;
// Ein Kalender → Termine der App. ab = frühester Tag; meldungen sammelt, was sich nicht genau abbilden lässt
function quelleZuTerminen(q, ziel, ab, meldungen) {
  const person = PERSONEN.includes(ziel) || kinder().some((k) => k.name === ziel) ? ziel : "", geb = ziel === "*geb", h = heute(), aus = [];
  if (q.art === "vcf") return q.kontakte.filter((k) => !k.aus).map((k) => ({ id: "ics-" + icsHash("vcf|" + k.name + "|" + k.tag), titel: "Geburtstag " + k.name, datum: `${k.jahr >= 1900 ? k.jahr : k.tag === "02-29" ? 2024 : h.slice(0, 4)}-${k.tag}`,
    ende: "", zeit: "", zeitEnde: "", ort: "", person: "", bereich: "", notiz: "", anleitung: "", rhythmus: { einheit: "jahr", intervall: 1 }, erinnern: null }));
  // Geänderte Einzeltermine einer Serie ersetzen den ursprünglichen Tag
  const ersetzt = new Map(), stamm = new Set(q.roh.filter((e) => !e.ersatz).map((e) => e.uid));
  for (const e of q.roh) if (e.ersatz && stamm.has(e.uid)) ersetzt.set(e.uid, (ersetzt.get(e.uid) || []).concat(e.ersatz.datum));
  for (const e of q.roh) {
    if (/CANCELLED/i.test(e.status || "")) continue;
    if (e.start.unbekannt) meldungen.zeitzone++;
    let titel = icsText2(e.summary) || "(ohne Titel)";
    // Feier oder Essen mit Uhrzeit bleibt ein normaler Termin im Kalender der Person
    const istGeb = geb || (istGebTitel(titel) && (/FREQ=YEARLY/i.test(e.rrule || "") || (!e.start.zeit && !e.rrule)));
    if (istGeb) titel = gebTitel(titel);
    // Ende: ganztägig nennt die Quelle den Tag danach; Mitternacht zählt zum Vortag
    const { zeit } = e.start; let datum = e.start.datum, ende = "", zeitEnde = "";
    let schluss = e.ende;
    if (!schluss && e.duration) { const min = icsDauer(e.duration); if (min) { const ms = Date.parse(`${datum}T${zeit || "00:00"}:00Z`) + min * 60e3, i = new Date(ms).toISOString(); schluss = { datum: i.slice(0, 10), zeit: zeit ? i.slice(11, 16) : "" }; } }
    if (schluss) {
      if (!zeit) ende = plusTage(schluss.datum, -1);
      else if (schluss.zeit === "00:00" && schluss.datum > datum) { ende = plusTage(schluss.datum, -1); zeitEnde = "23:59"; }
      else { ende = schluss.datum; zeitEnde = schluss.zeit; }
    }
    if (zeitEnde === zeit && ende <= datum) zeitEnde = "";
    const dauer = ende > datum ? Math.round((zuDatum(ende) - zuDatum(datum)) / 864e5) : 0;
    // Endet ein mehrtägiger Termin früher am Tag, als er begann, bliebe „Bis“ vor „Von“ – das Formular ließe das nicht zu
    if (dauer && zeitEnde && zeitEnde < zeit) { zeitEnde = ""; meldungen.endzeit++; }
    const uid = e.uid || `${titel}|${datum}|${zeit}`;
    const dazu = (d, teil = "", rhythmus = null) => aus.push({ id: "ics-" + icsHash(`${uid}|${e.ersatz ? e.ersatz.datum : ""}|${teil}|${ziel}`), titel, datum: d, ende: dauer ? plusTage(d, dauer) : "", zeit, zeitEnde, ort: icsText2(e.location).replace(/\n+/g, ", "),
      person: istGeb ? "" : person, bereich: "", notiz: icsNotiz(e.description), anleitung: "", rhythmus, erinnern: zeit ? icsErinnern(e.alarm) : null });
    if (istGeb) { if (datum < "1900") datum = (datum.slice(5) === "02-29" ? "2024" : h.slice(0, 4)) + datum.slice(4); dazu(datum, "geb", { einheit: "jahr", intervall: 1 }); continue; }
    if (!e.rrule || e.ersatz) {
      for (const d of [datum, ...e.rdate.map((x) => x.datum)]) if (plusTage(d, dauer) >= ab) dazu(d, d === datum ? "" : d);
      continue;
    }
    const r = regelLesen(e.rrule, e.start.versatz), ohne = [...new Set([...e.exdate.map((x) => x.datum), ...(ersetzt.get(e.uid) || [])])].sort();
    if (r.anzahl) { const l = r.fremd ? [] : regelTage(r, datum, "9999"); if (l.length) r.bis = l[l.length - 1]; }
    if (r.bis && plusTage(r.bis, dauer) < ab) continue;
    const serien = regelZuSerien(r, datum);
    if (serien) {
      for (const s0 of serien) {
        const s = serieVorruecken(s0, plusTage(ab < plusTage(h, -3650) ? plusTage(h, -3650) : ab, -dauer));
        if (r.bis && s.datum > r.bis) continue;
        const weg = ohne.filter((d) => d >= s.datum && (s.rhythmus.einheit !== "woche" || wtVon(d) === wtVon(s.datum)));
        dazu(s.datum, s.teil || "", { ...s.rhythmus, ...(r.bis ? { bis: r.bis } : {}), ...(weg.length ? { ohne: weg } : {}) });
      }
    } else if (r.fremd) { meldungen.fremd.push(titel); if (plusTage(datum, dauer) >= ab) dazu(datum); }
    else {
      const grenze = plusTage(h, IMPORT_VORAUS), l = regelTage(r, datum, grenze).filter((d) => plusTage(d, dauer) >= ab && !ohne.includes(d));
      if (!r.bis || r.bis > grenze) meldungen.einzeln.push(titel);
      l.forEach((d) => dazu(d, d));
    }
    for (const x of e.rdate) if (plusTage(x.datum, dauer) >= ab) dazu(x.datum, x.datum);
  }
  return aus;
}
/* auswahl[i] = "" (nicht übernehmen), Person, Kind, "*geb" oder "*allg". Ergebnis:
   neu = anzulegende Termine, beide = vorhandene Termine, die Peter und Jana gemeinsam haben, je = Zählung pro Quelle */
function importPlan(quellen, auswahl, d, ab) {
  const meldungen = { zeitzone: 0, endzeit: 0, einzeln: [], fremd: [] }, neu = [], beide = [], doppelt = { n: 0 };
  const ids = new Set([...d.termine.map((t) => t.id), ...(d.archiv || []).filter((a) => a.art === "termin").map((a) => a.ref)]), da = new Map();
  for (const t of d.termine) { const k = terminSchluessel(t); da.set(k, (da.get(k) || []).concat(t)); }
  const paar = (a, b) => (a === "Peter" && b === "Jana") || (a === "Jana" && b === "Peter");
  quellen.forEach((q, i) => {
    if (!auswahl[i]) return;
    for (const t of quelleZuTerminen(q, auswahl[i], ab, meldungen)) {
      const k = terminSchluessel(t), gleiche = da.get(k) || [];
      if (ids.has(t.id) || gleiche.some((g) => istGeburtstag(t) || g.person === t.person || g.person === "Peter & Jana" && ["Peter", "Jana"].includes(t.person))) { doppelt.n++; continue; }
      const anderer = gleiche.find((g) => paar(g.person, t.person) && (neu.includes(g) || g.quelle === "import"));
      if (anderer) { if (neu.includes(anderer)) anderer.person = "Peter & Jana"; else if (!beide.includes(anderer.id)) beide.push(anderer.id); doppelt.n++; continue; }
      ids.add(t.id); neu.push(t); da.set(k, gleiche.concat(t));
    }
  });
  return { neu, beide, doppelt: doppelt.n, meldungen };
}
// Vorschlag aus dem Namen des Kalenders; null = bitte wählen
function zielVorschlag(q) {
  if (q.art === "vcf") return "*geb";
  const n = q.name.toLowerCase(), kind = kinder().find((k) => n.includes(k.name.toLowerCase()));
  if (/feiertag|holiday|schulferien|abfall|müll/.test(n)) return "";
  if (/geburtstag|birthday/.test(n)) return "*geb";
  if (kind) return kind.name;
  const p = /peter/.test(n), j = /jana/.test(n);
  if (p && j) return /@/.test(n) ? null : "Peter & Jana";
  return p ? "Peter" : j ? "Jana" : /famil/.test(n) ? "Familie" : /kinder/.test(n) ? "Kinder" : null;
}

/* ---------- Oberfläche ---------- */
async function kalenderUebernehmen(dateien) {
  try {
    status("Kalender werden gelesen …");
    const quellen = await kalenderDateienLesen([...dateien]);
    if (!quellen.length) { status("Keine Termine oder Geburtstage in der Datei gefunden.", true); return; }
    const wahl = quellen.map(zielVorschlag); let zeitraum = "heute";
    const abTag = () => (zeitraum === "alle" ? "0000-01-01" : zeitraum === "jahr" ? plusTage(heute(), -365) : heute());
    const ziele = () => [["", "Nicht übernehmen"], ...PERSONEN.slice(0, 4).map((p) => [p, p]), ...kinder().map((k) => [k.name, k.name]), ["Familie", "Familie"], ["*geb", "Geburtstage"], ["*allg", "Allgemein"]];
    const dlg = blattOeffnen(blattHtml("Kalender übernehmen", `
      <p class="vorschau">Wem gehört welcher Kalender? Geburtstage kommen immer in den Kalender „Geburtstage“, egal wo sie standen.</p>
      <div class="feldgruppe">${quellen.map((q, i) => `<div class="feld"><label for="k-ziel-${i}">${esc(q.name)}<span class="e-sub">${q.art === "vcf" ? `${q.kontakte.length} Kontakte mit Geburtstag` : `${q.roh.length} Einträge in der Datei`}</span></label>
        <select id="k-ziel-${i}" data-ziel="${i}">${wahl[i] === null ? `<option value="?" selected>Bitte wählen</option>` : ""}${(q.art === "vcf" ? [["", "Nicht übernehmen"], ["*geb", "Geburtstage"]] : ziele()).map(([w, t]) => `<option value="${esc(w)}" ${wahl[i] === w ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></div>`).join("")}</div>
      ${kinder().length ? "" : `<p class="vorschau">Soll ein Kind einen eigenen Kalender bekommen, legen Sie es vorher unter Mehr → „Kalender der Kinder“ an.</p>`}
      <div class="seg-feld"><span class="lbl">Vergangene Termine</span><div class="segment" id="k-ab">${[["heute", "Keine"], ["jahr", "Letztes Jahr"], ["alle", "Alle"]].map(([w, t]) => `<button type="button" data-w="${w}" aria-pressed="${w === zeitraum}">${t}</button>`).join("")}</div></div>
      ${quellen.map((q, i) => (q.art !== "vcf" ? "" : `<details class="feldgruppe mehr-angaben"><summary>Kontakte auswählen</summary><p class="k-alle"><button type="button" class="knopf-klein" data-alle="${i}">Alle an oder ab</button></p>${q.kontakte.map((k, j) => `<label class="k-kontakt"><input type="checkbox" checked data-kontakt="${i}:${j}"><span>${esc(k.name)}</span><span class="e-sub">${k.tag.slice(3)}.${k.tag.slice(0, 2)}.${k.jahr >= 1900 ? k.jahr : ""}</span></label>`).join("")}</details>`)).join("")}
      <div id="k-ergebnis" aria-live="polite"></div>`,
      `<button type="button" class="knopf" data-zu>Abbrechen</button><button type="submit" class="knopf primaer" id="k-los">Übernehmen</button>`, "kform"));
    const offen = () => wahl.some((w) => w === null);
    const rechnen = () => {
      const p = importPlan(quellen, wahl, S.daten, abTag()), je = {};
      for (const t of p.neu) { const k = alleKalender(S.daten).find((x) => x.id === kalenderVon(t)); je[k.name] = (je[k.name] || 0) + 1; }
      const m = p.meldungen, namen = (l) => { const e = [...new Set(l)]; return e.slice(0, 4).map((x) => `„${esc(x)}“`).join(", ") + (e.length > 4 ? ` und ${e.length - 4} weitere` : ""); };
      const hinweise = [p.doppelt && `${p.doppelt} sind doppelt oder schon vorhanden und werden übersprungen.`, p.beide.length && `${p.beide.length} vorhandene Termine stehen bei Peter und Jana und werden zu „Peter & Jana“.`,
        m.einzeln.length && `Besondere Wiederholung, als Einzeltermine bis ${datumDe(plusTage(heute(), IMPORT_VORAUS))}: ${namen(m.einzeln)}.`, m.fremd.length && `Wiederholung nicht lesbar, nur der erste Termin zählt: ${namen(m.fremd)}.`,
        m.endzeit && `${m.endzeit} mehrtägige Termine werden ohne End-Uhrzeit übernommen.`, m.zeitzone && `${m.zeitzone} Termine haben eine unbekannte Zeitzone, bitte Uhrzeit prüfen.`].filter(Boolean);
      const kommend = p.neu.map((t) => ({ t, d: t.rhythmus ? vorkommen(t, heute(), plusTage(heute(), 400))[0]?.start : t.datum })).filter((x) => x.d).sort((a, b) => ((a.d < heute()) - (b.d < heute())) || a.d.localeCompare(b.d));
      $("#k-ergebnis", dlg).innerHTML = `<p class="vorschau"><b>${p.neu.length} Termin${p.neu.length === 1 ? "" : "e"} neu</b>${Object.keys(je).length ? ": " + Object.entries(je).map(([k, n]) => `${esc(k)} ${n}`).join(" · ") : ""}</p>${hinweise.map((x) => `<p class="vorschau">${x}</p>`).join("")}
        ${kommend.length ? `<div class="tabelle-rahmen"><table class="vorschau-tabelle"><thead><tr><th>Termin</th><th>Kalender</th><th>Wann</th></tr></thead><tbody>${kommend.slice(0, 60).map(({ t, d }) => `<tr><td>${esc(t.titel)}${t.rhythmus ? `<small>${esc(rhythmusText(t.rhythmus))}</small>` : ""}</td><td>${esc(alleKalender(S.daten).find((x) => x.id === kalenderVon(t)).name)}</td><td>${datumDe(d)}${t.zeit ? " " + t.zeit : ""}</td></tr>`).join("")}</tbody></table></div>${kommend.length > 60 ? `<p class="vorschau">Gezeigt sind die nächsten 60.</p>` : ""}` : ""}`;
      const los = $("#k-los", dlg); los.disabled = !offen() && !p.neu.length && !p.beide.length; los.textContent = p.neu.length ? `${p.neu.length} übernehmen` : "Übernehmen";
    };
    $$("[data-ziel]", dlg).forEach((s) => s.addEventListener("change", () => { wahl[+s.dataset.ziel] = s.value === "?" ? null : s.value; rechnen(); }));
    $$("#k-ab button", dlg).forEach((b) => b.addEventListener("click", () => { zeitraum = b.dataset.w; $$("#k-ab button", dlg).forEach((x) => x.setAttribute("aria-pressed", String(x === b))); rechnen(); }));
    $$("[data-kontakt]", dlg).forEach((c) => c.addEventListener("change", () => { const [i, j] = c.dataset.kontakt.split(":"); quellen[i].kontakte[j].aus = !c.checked; rechnen(); }));
    $$("[data-alle]", dlg).forEach((b) => b.addEventListener("click", () => { const q = quellen[+b.dataset.alle], an = q.kontakte.some((k) => k.aus); q.kontakte.forEach((k) => { k.aus = !an; }); $$(`[data-kontakt^="${b.dataset.alle}:"]`, dlg).forEach((c) => { c.checked = an; }); rechnen(); }));
    rechnen();
    $("#kform").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (offen()) { $(`#k-ziel-${wahl.indexOf(null)}`, dlg).focus(); status("Bitte für jeden Kalender wählen, wohin er gehört.", true); return; }
      const los = $("#k-los", dlg), jetzt = new Date().toISOString(), ab = abTag(); los.disabled = true; let n = 0;
      try {
        await speichern((d) => {   // gegen den frischen Stand rechnen, falls inzwischen ein anderes Gerät gespeichert hat
          const p = importPlan(quellen, wahl, d, ab); n = p.neu.length;
          for (const t of d.termine) if (p.beide.includes(t.id)) t.person = "Peter & Jana";
          d.termine.push(...p.neu.map((t) => ({ ...t, angelegt: jetzt, von: wer(), quelle: "import", importiert: jetzt })));
        });
        dlg.close(); status(`${n} Termine übernommen`); location.hash = "#kalender"; exportBald(); render();
      } catch (err) { los.disabled = false; fehler(err); }
    });
  } catch (e) { fehler(e); }
}
// Letzten Import zurücknehmen: nur, was dieser Import angelegt hat
function letzterImport(d = S.daten) {
  const am = d.termine.reduce((m, t) => (t.importiert && t.importiert > m ? t.importiert : m), "");
  return am ? { am, n: d.termine.filter((t) => t.importiert === am).length } : null;
}
async function importZuruecknehmen() {
  const l = letzterImport(); if (!l) return;
  if (!(await frage("Import zurücknehmen?", `${l.n} Termine vom ${amText(l.am)} werden entfernt, auch wenn sie danach geändert wurden. Alles andere bleibt. Danach können Sie die Datei neu einlesen.`, { ja: "Entfernen" }))) return;
  try { await DATENWAECHTER.erlauben(() => speichern((d) => { d.termine = d.termine.filter((t) => t.importiert !== l.am); })); status(`${l.n} Termine entfernt`); exportBald(); render(); } catch (e) { fehler(e); }
}
// Je Kind ein eigener Kalender: Die Namen stehen nur in der Datei im OneDrive
function kinderBlatt() {
  const alt = kinder(), benutzt = (n) => [...S.daten.termine, ...S.daten.aufgaben].filter((x) => x.person === n).length;
  let liste = alt.map((k) => ({ ...k, fest: benutzt(k.name) }));
  const dlg = blattOeffnen(blattHtml("Kalender der Kinder", `<p class="vorschau">Jedes Kind bekommt einen eigenen Kalender mit Farbe. „Kinder“ bleibt für Termine, die alle Kinder betreffen.</p><div id="kk-liste"></div><button type="button" class="knopf" id="kk-neu" style="margin-top:8px">Kind hinzufügen</button>`,
    `<button type="button" class="knopf" data-zu>Abbrechen</button><button type="submit" class="knopf primaer">Sichern</button>`, "kkform"));
  const zeichnen = () => {
    $("#kk-liste", dlg).innerHTML = liste.map((k, i) => `<div class="bereich-zeile"><input type="text" value="${esc(k.name)}" data-kn="${i}" aria-label="Name des Kindes" ${k.fest ? "readonly" : ""}>
      ${k.fest ? `<span class="e-sub">${k.fest} Eintr${k.fest === 1 ? "ag" : "äge"}</span>` : `<button type="button" class="knopf-klein" data-kw="${i}">Entfernen</button>`}
      <div class="farbwahl">${KIND_FARBEN.map((f, n) => `<button type="button" class="farbe${k.farbe === n + 1 ? " an" : ""}" style="--bf:var(--p-k${n + 1})" data-kf="${i}" data-f="${n + 1}" aria-label="Farbe ${f[1]}" aria-pressed="${k.farbe === n + 1}"></button>`).join("")}</div></div>`).join("") || `<p class="leise">Noch kein Kind angelegt.</p>`;
    $$("[data-kn]", dlg).forEach((x) => x.addEventListener("input", () => { liste[+x.dataset.kn].name = x.value; }));
    $$("[data-kf]", dlg).forEach((x) => x.addEventListener("click", () => { liste[+x.dataset.kf].farbe = +x.dataset.f; zeichnen(); }));
    $$("[data-kw]", dlg).forEach((x) => x.addEventListener("click", () => { liste.splice(+x.dataset.kw, 1); zeichnen(); }));
  };
  zeichnen();
  $("#kk-neu", dlg).addEventListener("click", () => { liste.push({ name: "", farbe: (liste.length % KIND_FARBEN.length) + 1 }); zeichnen(); $$("[data-kn]", dlg).pop()?.focus(); });
  $("#kkform", dlg).addEventListener("submit", async (e) => {
    e.preventDefault();
    const sauber = liste.map(({ fest, ...k }) => ({ ...k, name: icsSauber(k.name) })).filter((k) => k.name), klein = sauber.map((k) => k.name.toLowerCase());
    if (klein.some((n, i) => klein.indexOf(n) !== i || PERSONEN.some((p) => p.toLowerCase() === n))) { status("Dieser Name ist schon vergeben.", true); return; }
    try { await speichern((d) => { d.kinder = sauber; }); dlg.close(); status("Kalender der Kinder gesichert"); exportBald(); render(); } catch (err) { fehler(err); }
  });
}
