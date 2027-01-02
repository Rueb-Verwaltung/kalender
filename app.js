/* Kalender – Oberfläche. Drei Bereiche: Kalender · Aufgaben · Mehr (wie Real Cash und Scan-Eingang).
   Daten: eine JSON-Datei im OneDrive. Export: .ics und .xlsx, aktuell nach jeder Änderung, Archiv monatlich. */
"use strict";

const VERSION = "2.8";
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const ICON = {
  kalender: "M4 6.5h16V20H4zM4 10.5h16M8.5 3.5v4M15.5 3.5v4",
  aufgaben: "M4 6.5l1.5 1.5L8.5 5M11 7h9M4 12.5l1.5 1.5 3-3M11 13h9M11 19h9M5.5 19h.01",
  pfeil: "M9 6l6 6-6 6",
  links: "M15 6l-6 6 6 6",
  wieder: "M4 12a8 8 0 0 1 14-5.3M20 4v4h-4M20 12a8 8 0 0 1-14 5.3M4 20v-4h4",
  plus: "M12 5v14M5 12h14",
  ordner: "M3.5 6h6.5l2 2.5h8.5v11h-17z",
};
const ic = (n, cls = "") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[n]}"/></svg>`;
const BEREICHE = [["kalender", "Kalender"], ["aufgaben", "Aufgaben"], ["mehr", "Mehr"]];
const aktuellerBereich = () => { const h = location.hash.slice(1); if (h.startsWith("aufgabe=")) return "aufgaben"; return BEREICHE.some(([x]) => x === h) ? h : "kalender"; };
const konto = () => LS.get("konto", null);
// Gemeinsames Microsoft-Konto: wer am Gerät sitzt, wird einmal pro Gerät gewählt (für „von“, Kommentare, Meldungen)
const ICH = ["Peter", "Jana"];
// Person dieses Geräts: im Kalender gewählt, sonst die auf der Startseite gewählte (gleiche Adresse)
const geraetePerson = () => { try { const n = JSON.parse(localStorage.getItem("rb.person") || '""'); return ICH.includes(n) ? n : ""; } catch { return ""; } };
const wer = () => LS.get("ich", "") || geraetePerson();
function ichWaehlen(danach) {
  const dlg = blattOeffnen(blattHtml("Wer nutzt dieses Gerät?",
    `<p class="vorschau" style="margin:0 4px 12px">Damit Kommentare und Meldungen den richtigen Absender tragen. Ändern unter Mehr → Dieses Gerät.</p>
     <div class="typ-wahl">${ICH.map((p) => `<button type="button" class="knopf" data-ich="${p}"><i class="t-punkt" style="--pf:${personFlaeche(p)}"></i>${p}</button>`).join("")}</div>`,
    `<button type="button" class="knopf" data-zu>Später</button>`, "ichform"), { dlg: $("#dlg2"), klein: true });
  $$("[data-ich]", dlg).forEach((b) => b.addEventListener("click", () => { LS.set("ich", b.dataset.ich); dlg.close(); render(); if (danach) danach(); }));
}
// Wer soll von einem Eintrag erfahren? Ersteller und Zuständige, ohne mich selbst
function beteiligte(x) {
  const p = x.person === "Peter & Jana" || x.person === "Familie" ? ICH : ICH.includes(x.person) ? [x.person] : [];
  return [...new Set([x.von, ...p].filter((n) => ICH.includes(n) && n !== wer()))];
}
// Meldung als eigene Datei; der Flow „Rüb Mitteilungen“ schickt sie aufs Handy und löscht sie danach
// art = Kennung für die Schalter des Empfängers (C174, Liste in /push.js). Ergebnis „stumm“: Empfänger hat diese Art abgeschaltet
async function melden(an, text, art) {
  if (!an.length) return;
  // Kanal 2 (C79): gezielt an die Person; klappt das, braucht es keine Datei für Power Automate
  if (window.RB_PUSH?.konfiguriert()) {
    try {
      const r = await RB_PUSH.senden(await AUTH.token(), { an, art, titel: text, text: `von ${wer() || "?"}`, link: "https://rueb-verwaltung.github.io/kalender/" });
      if (RB_PUSH.erledigt(r, an)) return RB_PUSH.stumm(r, an) ? "stumm" : undefined;
    } catch (e) { console.warn("Push", e); }
  }
  if (!CFG.meldungen) return;
  try {
    await OD.ordnerSicher(CFG.meldungen);
    const name = `${new Date().toISOString().replace(/[:.]/g, "-")} ${uid()}.json`;
    await OD.dateiSchreiben(`${CFG.meldungen}/${name}`, JSON.stringify({ format: "rueb-meldung", version: 1, an: an.join(" & "), von: wer() || "?",
      text, link: "https://rueb-verwaltung.github.io/kalender/", zeit: new Date().toISOString() }), "application/json");
  } catch (e) { console.warn("Meldung", e); }
}

// Ansicht-Zustand (nur auf diesem Gerät)
const A = { monat: heute().slice(0, 7), tag: heute(), bereich: "", suche: "", ansicht: LS.get("ansicht", "monat"), wen: LS.get("wen", "meine") };
// „Meine“: mir zugeordnet, uns beiden, der Familie oder niemandem
const fuerMich = (a) => A.wen === "alle" || !wer() || !a.person || a.person === wer() || a.person === "Peter & Jana" || a.person === "Familie";

/* ---------- Auswertungen ---------- */
const offeneAufgaben = () => S.daten.aufgaben.filter((a) => !a.erledigt);
/* C131: Archiv statt Löschen. Abgehakte und archivierte Einträge wandern als vollständige Kopie
   (Anleitung, Wiederholung, Unterlage, Kommentare) nach d.archiv – mit Wer und Wann. Endgültig löschen lassen sich nur versehentlich angelegte Aufgaben (C258, aufgabeLoeschen). */
const archivListe = () => S.daten.archiv || [];
function archivAblegen(d, x, art, grund, extra = {}) {
  const e = { id: uid(), ref: x.id, art, grund, am: new Date().toISOString(), wer: wer() || "", eintrag: JSON.parse(JSON.stringify({ ...x, ...extra })) };
  (d.archiv = d.archiv || []).push(e);
  return e;
}
const amText = (iso) => { const t = new Date(iso); return isNaN(t) ? String(iso || "") : t.toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }); };
const passtFilter = (x) => (!A.bereich || x.bereich === A.bereich)
  && (!A.suche || `${x.titel} ${x.notiz} ${x.bereich}`.toLowerCase().includes(A.suche.toLowerCase()));
const alleBereiche = () => { const def = definierteBereiche().map((b) => b.name); return [...def, ...[...new Set([...S.daten.aufgaben, ...S.daten.termine].map((x) => x.bereich).filter(Boolean))].filter((b) => !def.includes(b)).sort((a, b) => a.localeCompare(b, "de"))]; };
// Künftige Wiederholungen einer Aufgabe, nur Anzeige: ab dem Tag, auf den das Abhaken heute springen würde
function vorschauTage(a, von, bis) {
  const aus = [], r = a.rhythmus, ende = r?.bis && r.bis < bis ? r.bis : bis;
  let d = naechsteFaelligkeit(a), i = 0;
  const tag = d ? r.tag || +a.faellig.slice(8, 10) : 0;
  while (d && d <= ende && i++ < 5000) { if (d >= von && !r.ohne?.includes(d)) aus.push(d); d = naechstes(d, r, tag); }
  return aus;
}
function eintraegeVon(von, bis) {
  const m = new Map(), dazu = (iso, e) => { if (!m.has(iso)) m.set(iso, []); m.get(iso).push(e); };
  for (const t of S.daten.termine.filter(passtFilter)) {
    for (const v of vorkommen(t, von, bis)) for (let d = v.start; d <= v.ende; d = plusTage(d, 1)) if (d >= von && d <= bis) dazu(d, { art: "termin", t, start: v.start });
  }
  for (const a of offeneAufgaben().filter((x) => x.faellig && passtFilter(x))) {
    if (a.faellig >= von && a.faellig <= bis) dazu(a.faellig, { art: "aufgabe", a });
    for (const d of vorschauTage(a, von, bis)) dazu(d, { art: "vorschau", a, datum: d });
  }
  if (!A.bereich && !A.suche) for (const f of feiertageZwischen(von, bis)) dazu(f.datum, { art: "fest", f });
  if (!A.bereich && !A.suche) for (const f of ferienZwischen(von, bis)) dazu(f.datum, { art: "ferien", f });
  for (const w of (S.wv || []).filter((x) => x.datum >= von && x.datum <= bis && passtFilter(x))) dazu(w.datum, { art: "wv", w });
  return m;
}

function render() {
  const b = aktuellerBereich();
  $$(".nav a").forEach((a) => a.setAttribute("aria-current", a.dataset.b === b ? "page" : "false"));
  $("#titel").textContent = BEREICHE.find(([x]) => x === b)[1];
  $(".nav").hidden = false;
  $(".plus").hidden = b === "mehr";
  const main = $("#inhalt");
  main.dataset.bild = A.tag === heute() && A.monat === heute().slice(0, 7) && !A.suche && !A.bereich ? "" : "aus";   // Wischbild nur vom Stand, mit dem der Kalender öffnet (wischen.js)
  main.innerHTML = (b === "mehr" ? "" : vorschlagKarten()) + (b === "kalender" ? viewKalender() : b === "aufgaben" ? viewAufgaben() : viewMehr());
  binde(main);
  untenLegen(main);
  standAktuell();
  masse();
}
function masse() {
  const r = document.documentElement.style, w = $("#werkzeug");
  r.setProperty("--nav-h", $(".nav").offsetHeight + "px");
  r.setProperty("--werkzeug-h", w.hidden ? "0px" : w.offsetHeight + "px");
}
// Suche und Filter in die Leiste über dem Menü legen (C122). Wird dort gerade getippt, bleibt das Feld stehen,
// sonst ginge beim Neuzeichnen die Tastatur zu.
function untenLegen(main) {
  const w = $("#werkzeug"), neu = $("[data-unten]", main), alt = w.firstElementChild;
  if (neu && alt && alt.dataset.unten === neu.dataset.unten && $("input:focus", alt)) neu.remove();
  else w.replaceChildren(...(neu ? [neu] : []));
  w.hidden = !neu;
}
const offlineText = () => { const n = OFFLINE.anzahl(); return n ? `Offline · ${n} Eingabe${n === 1 ? "" : "n"} warte${n === 1 ? "t" : "n"}` : S.offline ? "Offline · letzter Stand" : ""; };
function standAktuell() {
  const h = heute(), o = offeneAufgaben();
  const ueber = o.filter((a) => a.faellig && a.faellig < h).length + (S.wv || []).filter((w) => w.datum < h).length, heu = o.filter((a) => a.faellig === h).length + (S.wv || []).filter((w) => w.datum === h).length;
  $("#stand").textContent = [offlineText(), ueber && `${ueber} überfällig`, `${heu} heute`].filter(Boolean).join(" · ");
}

/* ---------- Kalender ---------- */
// Kennzeichnung: Farbstreifen (Bereich) und Kürzel (Person)
const farbStil = (x) => `style="--pf:${eintragFlaeche(x)}"`;
// Etiketten neben dem Namen: Art, Bereich, Person (in ihrer Farbe)
const extraEtiketten = (x) => `${x.von && x.von !== wer() && x.von !== x.person ? `<span class="chip">von ${esc(x.von)}</span>` : ""}${x.kommentare?.length ? `<span class="chip">${x.kommentare.length} Kommentar${x.kommentare.length === 1 ? "" : "e"}</span>` : ""}`;
const etiketten = (art, bereich, person, titel, x) => `<span class="etiketten">${x ? extraEtiketten(x) : ""}${art ? `<span class="chip">${art}</span>` : ""}${istGeburtstag(x || { titel }) ? `<span class="chip chip-person" style="--pf:var(--p-geb)">Geburtstag</span>` : ""}${bereich ? `<span class="chip chip-bereich" style="--bf:${bereichFarbe(bereich)}">${esc(bereich)}</span>` : ""}${person ? `<span class="chip chip-person" style="--pf:${personFlaeche(person)}">${esc(person)}</span>` : ""}</span>`;
function legende(liste) {
  const da = new Set(liste.map((x) => istGeburtstag(x) ? "*geb" : x.person || ""));
  const l = [["Peter", "Peter", personFlaeche("Peter")], ["Jana", "Jana", personFlaeche("Jana")], ["Peter & Jana", "Peter & Jana", personFlaeche("Peter & Jana")],
    ["Kinder", "Kinder", personFlaeche("Kinder")], ...kinder().map((k) => [k.name, esc(k.name), personFlaeche(k.name)]), ["Familie", "Familie", personFlaeche("Familie")], ["*geb", "Geburtstag", "var(--p-geb)"], ["", "Ohne Zuständigkeit", personFlaeche("")]].filter(([k]) => da.has(k));
  return l.length ? `<div class="legende">${l.map(([, t, f]) => `<span><i style="background:${f}"></i>${t}</span>`).join("")}</div>` : "";
}
const ansichtWahl = () => `<div class="segment k-ansicht" role="group" aria-label="Ansicht"><button type="button" data-ansicht="monat" aria-pressed="${A.ansicht !== "woche"}">Monat</button><button type="button" data-ansicht="woche" aria-pressed="${A.ansicht === "woche"}">Woche</button></div>`;
// Woche: sieben Tage untereinander, jeder Eintrag direkt anklickbar
function viewWoche() {
  const h = heute(), start = plusTage(A.tag, -((zuDatum(A.tag).getUTCDay() + 6) % 7)), ende = plusTage(start, 6);
  const e = eintraegeVon(start, ende);
  const kw = (() => { const d = zuDatum(plusTage(start, 3)), j = new Date(Date.UTC(d.getUTCFullYear(), 0, 4)); return 1 + Math.round(((d - j) / 864e5 - 3 + ((j.getUTCDay() + 6) % 7)) / 7); })();
  let tage = "";
  for (let i = 0; i < 7; i++) {
    const d = plusTage(start, i), l = [...(e.get(d) || [])].sort((p, q) => zeitSchluessel(p).localeCompare(zeitSchluessel(q)));
    tage += `<div class="karte woche-tag${d === h ? " heute" : ""}"><div class="karte-kopf"><h2>${wochentag(d)}, ${datumDe(d)}${d === h ? " · heute" : ""}</h2><span class="neben">${l.filter((x) => x.art !== "vorschau").length || ""}</span></div>${KONTO.zeile(d)}
      ${l.length ? `<ul class="liste">${l.map((x) => x.art === "termin" ? terminZeile(x.t, x.start) : x.art === "fest" ? festZeile(x.f) : x.art === "ferien" ? ferienZeile(x.f) : x.art === "wv" ? wvZeile(x.w) : x.art === "vorschau" ? vorschauZeile(x.a, x.datum) : aufgabeZeile(x.a)).join("")}</ul>` : `<p class="leer">–</p>`}</div>`;
  }
  return `<div class="karte kal"><div class="kal-kopf">
      <h2>KW ${kw} · ${datumDe(start).slice(0, 6)}–${datumDe(ende)}</h2></div>
    ${ansichtWahl()}</div>${tage}`;
}
// Reiter „Kalender“: Suchfeld und Wochenpfeile unten (C122); mit Suchbegriff Trefferliste statt Monat/Woche (C19)
function viewKalender() {
  const h = heute(), sucht = !!A.suche.trim(), woche = !sucht && A.ansicht === "woche";
  const montag = (d) => plusTage(d, -((zuDatum(d).getUTCDay() + 6) % 7));
  const feld = `<div data-unten="kalender">${woche ? `<div class="kal-kopf wz-woche">
      <button type="button" class="kal-pfeil" id="w-zurueck" aria-label="Vorige Woche">${ic("links")}</button>
      ${montag(A.tag) !== montag(h) ? `<button type="button" class="knopf knopf-klein" id="k-heute">Heute</button>` : `<span class="kal-wisch">diese Woche</span>`}
      <button type="button" class="kal-pfeil" id="w-vor" aria-label="Nächste Woche">${ic("pfeil")}</button></div>` : ""}
    <div class="filter"><input type="search" id="f-suche" placeholder="Termine und Aufgaben suchen" aria-label="Termine und Aufgaben suchen" value="${esc(A.suche)}" autocomplete="off"></div></div>`;
  return feld + (sucht ? kalenderTreffer() : kalenderAnsicht());
}
function kalenderTreffer() {
  const q = A.suche.trim().toLowerCase(), h = heute();
  const passt = (x) => `${x.titel} ${x.notiz || ""} ${x.bereich || ""} ${x.ort || ""} ${x.person || ""}`.toLowerCase().includes(q);
  const termine = S.daten.termine.filter(passt).map((t) => {
    const n = vorkommen(t, h, plusTage(h, 730))[0];
    return { t, start: n ? n.start : t.datum, kommt: !!n };
  }).sort((a, b) => (b.kommt - a.kommt) || (a.kommt ? a.start.localeCompare(b.start) : b.start.localeCompare(a.start))).slice(0, 30);
  const aufg = offeneAufgaben().filter(passt).slice(0, 30);
  if (!termine.length && !aufg.length) return `<div class="karte"><p class="leer">Nichts gefunden für „${esc(A.suche.trim())}“.</p></div>`;
  return `${termine.length ? `<div class="karte"><div class="karte-kopf"><h2>Termine</h2><span class="neben">${termine.length}</span></div><ul class="liste">${termine.map((x) => terminZeile(x.t, x.start, true)).join("")}</ul></div>` : ""}
    ${aufg.length ? `<div class="karte"><div class="karte-kopf"><h2>Offene Aufgaben</h2><span class="neben">${aufg.length}</span></div><ul class="liste">${aufg.map((a) => aufgabeZeile(a)).join("")}</ul></div>` : ""}`;
}
// Monatszelle: bis zu 3 Einträge mit Titel als farbige Etiketten (Farbe der Person), Rest als „+n“ (C125)
function monatChips(liste, h) {
  const sortiert = [...liste].sort((p, q) => zeitSchluessel(p).localeCompare(zeitSchluessel(q)));
  const chip = (x) => {
    if (x.art === "fest") return "";
    if (x.art === "ferien") return "";
    if (x.art !== "termin") return "";   // C126: Aufgaben nicht im Gitter, sie stehen getrennt in der Tagesübersicht
    return `<i class="kc" style="--pf:${eintragFlaeche(x.t)}">${esc(x.t.titel)}</i>`;
  };
  const chips = sortiert.map(chip).filter(Boolean);
  return chips.slice(0, 3).join("") + (chips.length > 3 ? `<i class="kc kc-mehr">+${chips.length - 3}</i>` : "");
}
// Wischen links/rechts blättert Monat bzw. Woche (C125); das Blatt folgt dem Finger und gleitet weiter (C198)
let wischVon = 0;
function wischen(el, weiter) {
  if (!el) return;
  el.dataset.wischEigen = "beide";   // hier blättern, nicht zur Startseite
  const ruhig = matchMedia("(prefers-reduced-motion: reduce)").matches, gleiten = (von, nach, ms) => el.animate([von, nach], { duration: ms, easing: "cubic-bezier(.2,.8,.3,1)" });
  const lage = (px, o = 1) => ({ transform: `translateX(${px}px)`, opacity: o });
  if (wischVon && !ruhig) gleiten(lage(wischVon * el.offsetWidth * 0.45, 0.2), lage(0), 220);
  wischVon = 0;
  let x0 = null, y0 = 0, quer = false;
  const los = () => { x0 = null; quer = false; el.style.transform = ""; };
  el.addEventListener("touchstart", (e) => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; quer = false; }, { passive: true });
  el.addEventListener("touchmove", (e) => {
    if (x0 === null) return;
    const t = e.touches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    if (!quer && (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.3)) return;
    quer = true; if (!ruhig) el.style.transform = `translateX(${dx * 0.7}px)`;
  }, { passive: true });
  el.addEventListener("touchend", (e) => {
    if (x0 === null) return;
    const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0; los();
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) { e.preventDefault(); wischVon = dx < 0 ? 1 : -1; weiter(wischVon); }
    else if (Math.abs(dx) > 10 && !ruhig) gleiten(lage(dx * 0.7), lage(0), 160);
  });
  el.addEventListener("touchcancel", los);
}
function kalenderAnsicht() {
  if (A.ansicht === "woche") return viewWoche();
  const [j, m] = A.monat.split("-").map(Number), erster = `${A.monat}-01`;
  const versatz = (zuDatum(erster).getUTCDay() + 6) % 7, start = plusTage(erster, -versatz);
  const ende = plusTage(start, 41), h = heute();
  const e = eintraegeVon(start, ende);
  let zellen = "";
  for (let i = 0; i < 42; i++) {
    const d = plusTage(start, i), liste = e.get(d) || [];
    const termine = liste.filter((x) => x.art === "termin"), aufg = liste.filter((x) => x.art === "aufgabe" || x.art === "wv");
    const fest = liste.find((x) => x.art === "fest"), ferien = liste.find((x) => x.art === "ferien"), geb = termine.some((x) => istGeburtstag(x.t));
    zellen += `<button type="button" class="kt${ferien ? " ferien" : ""}${d.slice(0, 7) !== A.monat ? " fremd" : ""}${d === h ? " heute" : ""}${d === A.tag ? " gewaehlt" : ""}" data-tag="${d}" aria-label="${datumDe(d)}${fest ? ", " + esc(fest.f.titel) : ""}${ferien ? ", " + esc(ferien.f.titel) : ""}${geb ? ", Geburtstag" : ""}: ${termine.length} Termine, ${aufg.length} Aufgaben">
      <span class="kt-zahl">${+d.slice(8)}</span>${geb ? TORTE : ""}${fest ? STERN : ""}
      <span class="kt-chips">${monatChips(liste, h)}</span>
    </button>`;
  }
  const tagListe = e.get(A.tag) || eintraegeVon(A.tag, A.tag).get(A.tag) || [];
  const ueberfaellig = A.tag === h ? offeneAufgaben().filter((a) => a.faellig && a.faellig < h && passtFilter(a)) : [];
  const wvUeber = A.tag === h ? (S.wv || []).filter((w) => w.datum < h && passtFilter(w)) : [];
  const imMonat = [...e.values()].flat().map((x) => x.t).filter(Boolean);
  const tagSortiert = [...tagListe].sort((p, q) => zeitSchluessel(p).localeCompare(zeitSchluessel(q)));
  const tagTermine = tagSortiert.filter((x) => ["termin", "fest", "ferien"].includes(x.art)), tagAufgaben = tagSortiert.filter((x) => x.art === "aufgabe" || x.art === "wv"), tagVorschau = tagSortiert.filter((x) => x.art === "vorschau");
  return `<div class="karte kal">
    <div class="kal-oben"><h2 class="kal-titel">${MONATE[m - 1]} ${j}</h2>${KONTO.kopf(A.tag, A.monat)}</div>
    <div class="kal-wt">${["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map((w) => `<span>${w}</span>`).join("")}</div>
    <div class="kal-gitter" id="k-gitter">${zellen}</div>
    <div class="kal-kopf kal-unten">
      <button type="button" class="kal-pfeil" id="k-zurueck" aria-label="Voriger Monat">${ic("links")}</button>
      ${A.monat !== h.slice(0, 7) || A.tag !== h ? `<button type="button" class="knopf knopf-klein" id="k-heute">Heute</button>` : `<span class="kal-wisch">wischen zum Blättern</span>`}
      <button type="button" class="kal-pfeil" id="k-vor" aria-label="Nächster Monat">${ic("pfeil")}</button>
    </div>
    ${legende(imMonat)}
    ${ansichtWahl()}
  </div>
  ${KONTO.karte(A.tag)}
  <div class="karte k-termine">
    <div class="karte-kopf"><h2>${wochentag(A.tag)}, ${datumDe(A.tag)} · Termine</h2><span class="neben">${tagTermine.length || ""}</span></div>
    ${tagTermine.length ? `<ul class="liste">${tagTermine.map(tagZeile).join("")}</ul>` : `<p class="leer">Keine Termine.</p>`}
  </div>
  <div class="karte k-aufgaben">
    <div class="karte-kopf"><h2>Aufgaben</h2><span class="neben">${tagAufgaben.length + ueberfaellig.length + wvUeber.length || ""}</span></div>
    ${tagAufgaben.length || tagVorschau.length || ueberfaellig.length || wvUeber.length ? `<ul class="liste">
      ${tagAufgaben.map(tagZeile).join("")}${tagVorschau.map(tagZeile).join("")}
      ${ueberfaellig.length || wvUeber.length ? `<li class="trenner">Überfällig</li>${wvUeber.map(wvZeile).join("")}${ueberfaellig.map((a) => aufgabeZeile(a)).join("")}` : ""}
    </ul>` : `<p class="leer">Keine Aufgaben fällig.</p>`}
  </div>`;
}
const tagZeile = (x) => x.art === "termin" ? terminZeile(x.t, x.start) : x.art === "fest" ? festZeile(x.f) : x.art === "ferien" ? ferienZeile(x.f) : x.art === "wv" ? wvZeile(x.w) : x.art === "vorschau" ? vorschauZeile(x.a, x.datum) : aufgabeZeile(x.a);
// mit Uhrzeit zuerst (nach Zeit), dann ganztägige Termine, dann Aufgaben ohne Zeit
const zeitSchluessel = (x) => { if (x.art === "fest" || x.art === "ferien") return "00"; if (x.art === "wv") return "3"; const y = x.t || x.a; return y.zeit ? "0" + y.zeit : x.art === "termin" ? "1" : "2"; };
const STERN = `<svg class="stern" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l3 6.6 7.2.8-5.4 4.8 1.5 7.1L12 17.7l-6.3 3.6 1.5-7.1L1.8 9.4 9 8.6z"/></svg>`;
// Geburtstagstorte mit drei Kerzen, oben links in der Monatszelle
const TORTE = `<svg class="torte" viewBox="0 0 24 24" aria-hidden="true"><path class="flamme" d="M5 0c1.6 2 2 2.9 2 3.8a2 2 0 0 1-4 0c0-.9.4-1.8 2-3.8zM12 0c1.6 2 2 2.9 2 3.8a2 2 0 0 1-4 0c0-.9.4-1.8 2-3.8zM19 0c1.6 2 2 2.9 2 3.8a2 2 0 0 1-4 0c0-.9.4-1.8 2-3.8z"/><path class="kerze" d="M4 7h2v5H4zM11 7h2v5h-2zM18 7h2v5h-2z"/><path d="M3 12h18a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z"/><path class="guss" d="M1 16.5c1.8 0 1.8 2 3.7 2s1.8-2 3.6-2 1.9 2 3.7 2 1.8-2 3.7-2 1.8 2 3.6 2 1.9-2 3.7-2"/></svg>`;
function festZeile(f) {
  return `<li class="fest-zeile"><span class="zeile"><span class="z-zeit">${STERN}Feiertag</span>
    <span class="zeile-haupt"><span class="zeile-titel">${esc(f.titel)}</span><span class="zeile-sub"><span>gesetzlich in Baden-Württemberg</span></span></span></span></li>`;
}
function ferienZeile(f) {
  const tage = f.start === f.ende ? "schulfrei" : `${wochentag(f.start)} ${datumDe(f.start)} bis ${wochentag(f.ende)} ${datumDe(f.ende)}`;
  return `<li class="fest-zeile"><span class="zeile"><span class="z-zeit"><i class="t-punkt ferien" aria-hidden="true"></i>Schule</span>
    <span class="zeile-haupt"><span class="zeile-titel">${esc(f.titel)}</span><span class="zeile-sub"><span>${tage}</span></span></span></span></li>`;
}
// Schulferien einmal im Monat auffrischen (öffentliche Daten, keine Anmeldung); Fehler sind egal, dann gilt die eingebaute Liste
function ferienLaden(erzwingen = false) {
  const c = LS.get("schulferien", null);
  if (c && Array.isArray(c.liste) && c.liste.length) FERIEN_LISTE = c.liste;
  if (!erzwingen && c && c.monat === heute().slice(0, 7)) return Promise.resolve(false);
  const von = `${+heute().slice(0, 4) - 1}-08-01`, bis = `${+heute().slice(0, 4) + 2}-12-31`;
  return fetch(`https://openholidaysapi.org/SchoolHolidays?countryIsoCode=DE&subdivisionCode=DE-BW&languageIsoCode=DE&validFrom=${von}&validTo=${bis}`, { headers: { accept: "application/json" } })
    .then((r) => (r.ok ? r.json() : null)).then((d) => {
      const liste = (d || []).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.startDate) && /^\d{4}-\d{2}-\d{2}$/.test(x.endDate))
        .map((x) => [x.startDate, x.endDate, (x.name || []).find((n) => n.language === "DE")?.text || "Schulferien"]).sort((a, b) => a[0].localeCompare(b[0]));
      if (liste.length < 4) return false;
      // bekannte ältere Einträge behalten, neue ergänzen
      const alt = FERIEN_LISTE.filter(([s]) => s < liste[0][0]);
      FERIEN_LISTE = [...alt, ...liste]; LS.set("schulferien", { monat: heute().slice(0, 7), liste: FERIEN_LISTE });
      if (S.daten && !blattOffen()) render();
      return true;
    }).catch(() => false);
}
// Wiedervorlage: öffnet den Ordner im OneDrive; erledigt ist sie, wenn der Ordner dort weg oder umbenannt ist
function wvZeile(w) {
  const kl = w.datum < heute() ? "neg" : "";
  return `<li class="markiert" ${farbStil(w)}><a class="zeile" href="${esc(w.link)}" target="_blank" rel="noopener">
    <span class="z-zeit"><i class="t-punkt" aria-hidden="true"></i>Wiedervorl.</span>
    <span class="zeile-haupt"><span class="zeile-titel">${esc(w.titel)}</span>
    <span class="zeile-sub"><span class="${kl}">${wochentag(w.datum)} ${datumDe(w.datum)}</span><span>im OneDrive öffnen</span>${etiketten("", "", w.person, w.titel)}</span></span>
    ${ic("pfeil", "pfeil")}</a></li>`;
}
function terminZeile(t, start, mitDatum = false) {
  const zeit = (mitDatum ? `${wochentag(start)} ${start.slice(8, 10)}.${start.slice(5, 7)}.${start.slice(2, 4)} ` : "") + (t.zeit ? `${t.zeit}${t.zeitEnde ? "–" + t.zeitEnde : ""}` : mitDatum ? "" : "ganztägig");
  return `<li class="markiert" ${farbStil(t)}><button class="zeile" data-termin="${esc(t.id)}" data-start="${esc(start)}">
    <span class="z-zeit"><i class="t-punkt" aria-hidden="true"></i>${esc(zeit)}</span>
    <span class="zeile-haupt"><span class="zeile-titel">${esc(t.titel)}</span>
    <span class="zeile-sub">${[t.ort, t.rhythmus && rhythmusText(t.rhythmus), t.ende && t.ende > t.datum && `bis ${datumDe(plusTage(start, (zuDatum(t.ende) - zuDatum(t.datum)) / 864e5))}`].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join("")}${etiketten("Termin", t.bereich, t.person, t.titel, t)}</span></span>
    ${ic("pfeil", "pfeil")}</button></li>`;
}
// Bereiche und Farben verwalten (C121): Name + Farbe; Entfernen nimmt nur die Farbe weg, Einträge behalten ihren Bereich
const BEREICH_FARBEN = ["#5b9cf5", "#4cc38a", "#e5b84b", "#f08c4a", "#a78bfa", "#3cc7c7", "#f07fb0", "#e5484d", "#8bc34a", "#9a9a9a"];
function bereicheBlatt() {
  let liste = definierteBereiche().map((b) => ({ ...b }));
  const zeile = (b, i) => `<div class="bereich-zeile"><input type="text" value="${esc(b.name)}" data-bn="${i}" aria-label="Name">
    <button type="button" class="knopf-klein" data-bw="${i}">Entfernen</button>
    <div class="farbwahl">${BEREICH_FARBEN.map((f) => `<button type="button" class="farbe${b.farbe === f ? " an" : ""}" style="--bf:${f}" data-bf="${i}" data-f="${f}" aria-label="Farbe ${f}"></button>`).join("")}</div></div>`;
  const dlg = blattOeffnen(blattHtml("Bereiche und Farben", `<p class="vorschau" style="margin:0 4px 10px">Jede Aufgabe und jeder Termin kann einem Bereich zugeordnet werden. Die Farbe steht am Bereich – die Farbe der Person bleibt am Rand.</p>
    <div id="b-liste"></div><button type="button" class="knopf" id="b-neu" style="margin-top:8px">Bereich hinzufügen</button>`,
    `<button type="button" class="knopf" data-zu>Abbrechen</button><button type="submit" class="knopf primaer">Sichern</button>`, "bform"));
  const zeichnen = () => {
    $("#b-liste", dlg).innerHTML = liste.map(zeile).join("") || `<p class="leise">Noch keine Bereiche.</p>`;
    $$("[data-bn]", dlg).forEach((i) => i.addEventListener("input", () => { liste[+i.dataset.bn].name = i.value; }));
    $$("[data-bf]", dlg).forEach((b) => b.addEventListener("click", () => { liste[+b.dataset.bf].farbe = b.dataset.f; zeichnen(); }));
    $$("[data-bw]", dlg).forEach((b) => b.addEventListener("click", () => { liste.splice(+b.dataset.bw, 1); zeichnen(); }));
  };
  zeichnen();
  $("#b-neu", dlg).addEventListener("click", () => { liste.push({ name: "", farbe: BEREICH_FARBEN[liste.length % BEREICH_FARBEN.length] }); zeichnen(); $$("[data-bn]", dlg).pop()?.focus(); });
  $("#bform", dlg).addEventListener("submit", async (e) => {
    e.preventDefault();
    const sauber = liste.map((b) => ({ name: b.name.trim(), farbe: b.farbe })).filter((b) => b.name);
    if (new Set(sauber.map((b) => b.name.toLowerCase())).size !== sauber.length) { const n = sauber.map((b) => b.name.toLowerCase()), d = n.find((x, i) => n.indexOf(x) !== i); $$("[data-bn]", dlg).filter((i) => i.value.trim().toLowerCase() === d).pop()?.focus(); status("Ein Bereich steht doppelt.", true); return; }
    try { await speichern((d) => { d.bereiche = sauber; }); dlg.close(); status("Bereiche gesichert"); render(); } catch (err) { fehler(err); }
  });
}
// Bezug einer Aufgabe: die Unterlage, aus der sie stammt (Scan im Büro oder E-Mail)
function bezugHtml(b, i = 0, weg = false) {
  const was = b.art === "mail" ? "E-Mail" : "Datei";
  return `<div class="bezug"><span class="bezug-text"><span class="lbl">Unterlage · ${was}</span>${esc(b.name || b.titel || was)}${b.ordner ? `<span class="leise">in ${esc(b.ordner)}</span>` : ""}</span>
    <button type="button" class="knopf-klein"${i ? "" : ' id="e-bezug"'} data-bezug="${i}">${b.id ? "Öffnen" : "In Outlook öffnen"}</button>${weg ? `<button type="button" class="bezug-weg" data-bezug-weg="${i}" aria-label="${esc(b.name || was)} von der Aufgabe lösen">✕</button>` : ""}</div>`;
}
async function onedriveOeffnen(holen) {
  const fenster = window.open("", "_blank");
  try {
    const url = await holen();
    if (!url) throw new Error("Die Unterlage wurde nicht gefunden – evtl. verschoben oder gelöscht.");
    if (fenster) fenster.location = url; else location.href = url;
  } catch (e) { fenster?.close(); fehler(e); }
}
const webAdresse = async (id) => (await graph(`${GRAPH}/items/${encodeURIComponent(id)}?$select=webUrl`))?.webUrl || "";
function bezugBinden(el, liste) {
  // Abgelegte Datei (auch die E-Mail als .eml) geht vor dem Outlook-Link: der ändert sich beim Archivieren
  $$("[data-bezug]", el).forEach((k) => k.addEventListener("click", () => {
    const b = liste[+k.dataset.bezug];
    if (b.id) return ANZEIGE.oeffnen(b);   // in der App (C118 Fotos, Videos, Ton; C207 E-Mail, PDF, Text, Office)
    onedriveOeffnen(async () => b.url || "");   // alte Einträge haben nur den Outlook-Link
  }));
}
function aufgabeZeile(a, opt) {
  const ohneArt = !!(opt && opt.ohneArt);   // im Reiter „Aufgaben“ ist alles eine Aufgabe
  const h = heute(), kl = a.faellig && a.faellig < h ? "neg" : a.faellig && a.faellig <= plusTage(h, 7) ? "bald" : "";
  return `<li class="a-zeile markiert" ${farbStil(a)}><button type="button" class="haken" data-erledigt="${esc(a.id)}" aria-label="„${esc(a.titel)}“ erledigt"></button>
    <button class="zeile" data-aufgabe="${esc(a.id)}">
    <span class="zeile-haupt"><span class="zeile-titel">${esc(a.titel)}</span>
    <span class="zeile-sub">${a.faellig ? `<span class="${kl}">${wochentag(a.faellig)} ${datumDe(a.faellig)}${a.zeit ? `, ${esc(a.zeit)}${a.zeitEnde ? "–" + esc(a.zeitEnde) : ""}` : ""}</span>` : ""}${a.ort ? `<span>${esc(a.ort)}</span>` : ""}${a.rhythmus ? `<span class="wdh">${ic("wieder")}${esc(rhythmusText(a.rhythmus))}</span>` : ""}${((u) => (u.length ? `<span class="chip chip-bezug">${u.length > 1 ? `${u.length} Unterlagen` : u[0].art === "mail" ? "Mail" : "Datei"}</span>` : ""))(unterlagen(a))}${a.anleitung ? `<span class="chip chip-bezug">Anleitung</span>` : ""}${etiketten(ohneArt ? "" : "Aufgabe", a.bereich, a.person, a.titel, a)}</span></span>
    ${ic("pfeil", "pfeil")}</button></li>`;
}
// Künftige Wiederholung: blass und ohne Haken, abgehakt wird immer die aktuelle Fälligkeit
function vorschauZeile(a, datum) {
  return `<li class="a-zeile markiert vorschau-zeile" ${farbStil(a)}><span class="haken-leer" aria-hidden="true"></span>
    <button class="zeile" data-aufgabe="${esc(a.id)}">
    <span class="zeile-haupt"><span class="zeile-titel">${esc(a.titel)}</span>
    <span class="zeile-sub"><span class="wdh">${ic("wieder")}Vorschau ${wochentag(datum)} ${datumDe(datum)}${a.zeit ? `, ${esc(a.zeit)}` : ""}</span><span>aktuell fällig ${wochentag(a.faellig)} ${datumDe(a.faellig)}</span>${etiketten("", "", a.person, a.titel)}</span></span>
    ${ic("pfeil", "pfeil")}</button></li>`;
}

/* ---------- Aufgaben ---------- */
function viewAufgaben() {
  const h = heute(), w = plusTage(h, 7), m30 = plusTage(h, 30);
  const l = offeneAufgaben().filter(passtFilter).filter(fuerMich).sort((a, b) => (a.faellig || "9999").localeCompare(b.faellig || "9999") || a.titel.localeCompare(b.titel, "de"));
  const gruppen = [
    ["Überfällig", l.filter((a) => a.faellig && a.faellig < h)],
    ["Heute", l.filter((a) => a.faellig === h)],
    ["Nächste 7 Tage", l.filter((a) => a.faellig > h && a.faellig <= w)],
    ["Nächste 30 Tage", l.filter((a) => a.faellig > w && a.faellig <= m30)],
    ["Später", l.filter((a) => a.faellig > m30)],
    ["Ohne Datum", l.filter((a) => !a.faellig)],
  ].filter(([, x]) => x.length);
  // Erledigt: ältere Einträge (erledigt in der Liste) und das Archiv (seit C131, mit Wer und Wann)
  const fertig = [
    ...S.daten.aufgaben.filter((a) => a.erledigt && passtFilter(a)).map((a) => ({ titel: a.titel, am: String(a.erledigt), wer: "", knopf: `data-aufgabe="${esc(a.id)}"` })),
    ...archivListe().filter((e) => e.grund === "erledigt" && e.art !== "termin" && passtFilter(e.eintrag || {})).map((e) => ({ titel: e.eintrag?.titel || "", am: e.am, wer: e.wer, knopf: `data-archiv="${esc(e.id)}"` })),
  ].sort((a, b) => b.am.localeCompare(a.am)).slice(0, 30);
  return `${wer() ? `<div class="zuruf-zeile"><div class="segment" role="group" aria-label="Wessen Aufgaben"><button type="button" data-wen="meine" aria-pressed="${A.wen !== "alle"}">Meine</button><button type="button" data-wen="alle" aria-pressed="${A.wen === "alle"}">Alle</button></div>
    <button type="button" class="knopf" id="zuruf-neu">Zuruf an ${esc(ICH.filter((p) => p !== wer()).join(" & "))}</button></div>${zurufeHtml()}` : ""}
  <div class="filter" data-unten="aufgaben">
    <input type="search" id="f-suche" placeholder="Suchen" aria-label="Aufgaben suchen" value="${esc(A.suche)}" autocomplete="off">
    <select id="f-bereich" aria-label="Bereich"><option value="">Alle Bereiche</option>${alleBereiche().map((b) => `<option ${A.bereich === b ? "selected" : ""}>${esc(b)}</option>`).join("")}</select>
  </div>
  ${(S.wv || []).filter(passtFilter).length ? `<div class="karte"><div class="karte-kopf"><h2>Wiedervorlage</h2><span class="neben">${(S.wv || []).filter(passtFilter).length}</span></div><p class="hinweis" style="margin:0 0 6px">Aus dem OneDrive-Ordner „${esc(CFG.wiedervorlage)}“. Erledigt, wenn der Ordner dort weg ist.</p><ul class="liste">${(S.wv || []).filter(passtFilter).map(wvZeile).join("")}</ul></div>` : ""}
  ${gruppen.length ? gruppen.map(([titel, x]) => `<div class="karte"><div class="karte-kopf"><h2${titel === "Überfällig" ? ' class="neg"' : ""}>${titel}</h2><span class="neben">${x.length}</span></div><ul class="liste">${x.map((a) => aufgabeZeile(a, { ohneArt: true })).join("")}</ul></div>`).join("")
    : `<div class="karte"><p class="leer">${S.daten.aufgaben.length ? "Keine offenen Aufgaben für diesen Filter." : "Noch keine Aufgaben. Mit + anlegen oder unter Mehr aus Outlook/Excel importieren."}</p></div>`}
  ${fertig.length ? `<details class="karte klapp"><summary class="karte-kopf"><h2>Erledigt</h2><span class="neben">${fertig.length}</span></summary><ul class="liste">${fertig.map((a) => `<li><button class="zeile" ${a.knopf}><span class="zeile-haupt"><span class="zeile-titel erledigt">${esc(a.titel)}</span><span class="zeile-sub"><span>erledigt ${datumDe(a.am.slice(0, 10))}${a.wer ? " · " + esc(a.wer) : ""}</span></span></span>${ic("pfeil", "pfeil")}</button></li>`).join("")}</ul>
    <button type="button" class="knopf" id="a-archiv" style="margin:8px 0 4px">Ganzes Archiv (${archivListe().length})</button></details>` : ""}`;
}

/* ---------- Wischen nach rechts hakt ab (C18) ----------
   Nur waagerechte Bewegungen; Scrollen bleibt unberührt. Ab 90 px wird abgehakt wie mit dem Kreis. */
function wischenBinden(main) {
  $$(".a-zeile", main).forEach((li) => {
    const haken = li.querySelector("[data-erledigt]");
    if (!haken) return;
    li.dataset.wischEigen = "rechts";   // nach rechts hakt ab, sonst führt Wischen zur Startseite (wischen.js)
    let x0 = 0, y0 = 0, dx = 0, aktiv = false, aus = false;
    li.addEventListener("touchstart", (e) => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; dx = 0; aktiv = false; aus = false; }, { passive: true });
    li.addEventListener("touchmove", (e) => {
      if (aus) return;
      const t = e.touches[0], mx = t.clientX - x0, my = t.clientY - y0;
      if (!aktiv) {
        if (Math.abs(my) > 10 && Math.abs(my) >= Math.abs(mx)) { aus = true; return; }
        if (mx > 12 && mx > Math.abs(my)) aktiv = true; else return;
      }
      dx = Math.max(0, mx);
      li.style.transform = `translateX(${Math.min(dx, 160)}px)`;
      li.classList.toggle("wisch-ok", dx > 90);
    }, { passive: true });
    li.addEventListener("touchend", () => {
      if (!aktiv) return;
      const ok = dx > 90;
      li.style.transition = "transform .18s ease-out"; li.style.transform = "";
      setTimeout(() => { li.style.transition = ""; li.classList.remove("wisch-ok"); }, 200);
      // Den Klick, den der Browser nach dem Wischen auslöst, nicht als Öffnen werten
      if (ok && !haken.disabled) haken.click();
      const schlucken = (e) => { e.stopPropagation(); e.preventDefault(); };
      li.addEventListener("click", schlucken, { capture: true });
      setTimeout(() => li.removeEventListener("click", schlucken, { capture: true }), 400);
    });
  });
}

/* ---------- Zuruf (C43) ----------
   „Jana an Peter: bitte Müll rausbringen“ wird eine Aufgabe für Peter (zuruf: true, von: Jana) mit Meldung.
   Die Absenderin sieht oben in „Aufgaben“, ob offen, geplant (Datum gesetzt) oder erledigt. */
function zurufStand(a) {
  if (a.erledigt) return { t: `erledigt ${datumDe(String(a.erledigt).slice(0, 10))}`, k: "pos" };
  if (a.faellig) return { t: `geplant ${datumDe(a.faellig)}`, k: "" };
  return { t: "offen", k: "warn" };
}
function zurufeHtml() {
  const grenze = plusTage(heute(), -14);
  const l = S.daten.aufgaben.filter((a) => a.zuruf && a.von === wer() && a.person !== wer() && (!a.erledigt || String(a.erledigt).slice(0, 10) >= grenze))
    .sort((a, b) => String(b.angelegt).localeCompare(String(a.angelegt))).slice(0, 8);
  if (!l.length) return "";
  return `<div class="karte"><div class="karte-kopf"><h2>Meine Zurufe</h2><span class="neben">${l.filter((a) => !a.erledigt).length} offen</span></div><ul class="liste">${l.map((a) => {
    const s = zurufStand(a);
    return `<li><button class="zeile" data-aufgabe="${esc(a.id)}"><span class="zeile-haupt"><span class="zeile-titel${a.erledigt ? " erledigt" : ""}">${esc(a.titel)}</span><span class="zeile-sub"><span>an ${esc(a.person)}</span></span></span><span class="chip zuruf-stand ${s.k}">${esc(s.t)}</span></button></li>`;
  }).join("")}</ul></div>`;
}
function zurufOeffnen() {
  const andere = ICH.filter((p) => p !== wer());
  const dlg = blattOeffnen(blattHtml("Zuruf",
    `<div class="feldgruppe"><div class="feld"><label for="z-an">An</label><select id="z-an">${andere.map((p) => `<option>${esc(p)}</option>`).join("")}</select></div>
     <div class="feld block"><label for="z-text">Was soll erledigt werden?</label><textarea id="z-text" rows="2" placeholder="z. B. Bitte Müll rausbringen"></textarea></div>
     <div class="feld"><label for="z-datum">Bis wann? (optional)</label><input type="date" id="z-datum"></div></div>
     <p class="hinweis" style="margin:4px 4px 0">Wird eine Aufgabe für die Person, mit Mitteilung. Du siehst hier, ob sie offen, geplant oder erledigt ist.</p>`,
    `<button type="button" class="knopf" data-zu>Abbrechen</button><button type="submit" class="knopf primaer">Senden</button>`, "zform"), { klein: true });
  $("#z-text", dlg).focus();
  $("#zform", dlg).addEventListener("submit", async (e) => {
    e.preventDefault();
    const titel = $("#z-text", dlg).value.trim(), an = $("#z-an", dlg).value, datum = $("#z-datum", dlg).value;
    if (!titel) { $("#z-text", dlg).focus(); status("Bitte eintragen, was erledigt werden soll.", true); return; }
    try {
      await speichern((d) => { d.aufgaben.push({ id: uid(), angelegt: new Date().toISOString(), von: wer(), titel, faellig: datum, zeit: "", zeitEnde: "", ort: "", person: an, bereich: "", notiz: "", rhythmus: null, erinnern: null, zuruf: true }); });
      dlg.close(); status(`Zuruf an ${an} gesendet`); render();
      melden([an], `Zuruf von ${wer()}: ${titel}${datum ? ` (bis ${datumDe(datum)})` : ""}`, "meldung.zuruf")
        .then((r) => { if (r === "stumm") status(`Zuruf gespeichert. ${an} hat Zuruf-Mitteilungen auf dem Handy abgeschaltet.`); });
    } catch (err) { fehler(err); }
  });
}

/* ---------- Mehr ---------- */
function viewMehr() {
  const d = S.daten, k = konto(), akt = LS.get("exportAktuell", null);
  return `
  <div class="gruppe"><h2>Excel</h2>
    <button class="eintrag" id="m-excel"><span class="e-text">${S.excel ? `Änderungen aus Excel prüfen (${S.excel.liste.length})` : "Änderungen aus Excel holen"}<span class="e-sub">In „Aufgaben aktuell.xlsx“ dürfen Sie arbeiten: Zeilen ändern, neue Zeilen ohne ID anfügen. Die App übernimmt es nach Ihrer Bestätigung und überschreibt die Excel bis dahin nicht.</span></span>${ic("pfeil", "pfeil")}</button>
  </div>
  <div class="gruppe"><h2>Archiv</h2>
    <button class="eintrag" id="m-archiv"><span class="e-text">Archiv (${archivListe().length})<span class="e-sub">Abgehakte und archivierte Aufgaben und Termine – mit Wer und Wann, Anleitung und Wiederholung. Wiederherstellen oder erneut anlegen.</span></span>${ic("pfeil", "pfeil")}</button>
    ${ABLAGE.mehrHtml()}
  </div>
  <div class="gruppe"><h2>Bereiche</h2>
    <button class="eintrag" id="m-bereiche"><span class="e-text">Bereiche und Farben<span class="e-sub">${definierteBereiche(d).length ? definierteBereiche(d).map((b) => `<i class="t-punkt" style="--pf:${esc(b.farbe)}"></i>${esc(b.name)}`).join(" ") : "Noch keine festen Bereiche – z. B. je Immobilie, Eltern, Privat, Finanzen"}</span></span>${ic("pfeil", "pfeil")}</button>
  </div>
  <div class="gruppe"><h2>Kinder</h2>
    <button class="eintrag" id="m-kinder"><span class="e-text">Kalender der Kinder<span class="e-sub">${kinder(d).length ? kinder(d).map((k) => `<i class="t-punkt" style="--pf:${personFlaeche(k.name)}"></i>${esc(k.name)}`).join(" ") : "Je Kind ein eigener Kalender mit Farbe"}</span></span>${ic("pfeil", "pfeil")}</button>
  </div>
  <div class="gruppe"><h2>Geburtstage</h2>
    <div class="seg-feld"><span class="lbl">Erinnern (9 Uhr, im Export für iPhone/Outlook/Google und als Mitteilung)</span><div class="segment" id="m-geb">${GEB_WAHL.map(([w, t]) => `<button type="button" data-w="${w}" aria-pressed="${gebErinnern(d).includes(w)}">${t}</button>`).join("")}</div></div>
  </div>
  <div class="gruppe"><h2>Export</h2>
    <div class="eintrag"><span class="e-text">Immer aktuell im OneDrive<span class="e-sub">${esc(CFG.export)}: „Kalender aktuell.ics“ und „Aufgaben aktuell.xlsx“, nach jeder Änderung neu${akt ? " · zuletzt " + esc(new Date(akt).toLocaleString("de-DE")) : ""}</span></span></div>
    <div class="eintrag"><span class="e-text">Monatliche Sicherung<span class="e-sub">${esc(CFG.archiv)} · ${d.export?.monat ? "zuletzt für " + esc(d.export.monat) : "noch keine"} (beim ersten Öffnen im Monat)</span></span></div>
    <button class="eintrag" id="m-kalender"><span class="e-text">Einzelne Kalender exportieren<span class="e-sub">${alleKalender(d).map((k) => `<i class="t-punkt" style="--pf:${k.flaeche}"></i>${esc(k.name)}`).join(" ")}<br>Je Kalender eine .ics-Datei – für iPhone, iPad, Android, Outlook, Google; auch ohne diese App. Immer aktuell auch im OneDrive unter „Einzelne Kalender“.</span></span>${ic("pfeil", "pfeil")}</button>
    <button class="eintrag" id="m-export"><span class="e-text">Jetzt exportieren und herunterladen<span class="e-sub">.ics öffnet Outlook, Google und Apple Kalender · .xlsx öffnet Excel</span></span>${ic("pfeil", "pfeil")}</button>
  </div>
  <div class="gruppe"><h2>Jahresdaten</h2>
    ${jahresdaten().map((j) => `<div class="eintrag jd${j.faellig ? " jd-faellig" : ""}" id="jd-${j.id}"><span class="e-text">${esc(j.titel)}<span class="e-sub">${j.bis ? `bekannt bis ${wochentag(j.bis)} ${datumDe(j.bis)}` : "noch nicht eingespielt"}${j.faellig ? " · <b>bitte erneuern</b>" : " · aktuell"}</span><span class="e-sub">${esc(j.hilfe)}</span>
      <span class="jd-knoepfe">${j.id === "ferien" ? `<button type="button" class="knopf klein" id="jd-ferien-laden">Jetzt neu laden</button>` : `<button type="button" class="knopf klein" id="jd-abfall-import">Datei einspielen</button>`}<a class="knopf klein" href="${esc(j.link)}" target="_blank" rel="noopener">Quelle öffnen</a></span></span></div>`).join("")}
  </div>
  <div class="gruppe"><h2>Import</h2>
    <button class="eintrag" id="m-ics"><span class="e-text">Kalender übernehmen<span class="e-sub">Aus Google, iPhone oder Outlook: .ics oder .zip, je Person ein Kalender. Geburtstage auch aus Kontakten (.vcf). Vorher sehen Sie eine Vorschau.</span></span>${ic("pfeil", "pfeil")}</button>
    <input type="file" id="m-ics-datei" accept=".ics,.zip,.vcf,text/calendar,text/vcard,text/x-vcard,application/zip,application/x-zip-compressed" multiple hidden>
    ${((l) => (l ? `<button class="eintrag" id="m-ics-zurueck"><span class="e-text">Letzten Import zurücknehmen<span class="e-sub">${l.n} Termine vom ${esc(amText(l.am))}</span></span>${ic("pfeil", "pfeil")}</button>` : ""))(letzterImport(d))}
    <button class="eintrag" id="m-import"><span class="e-text">Aufgaben aus Excel importieren<span class="e-sub">Outlook-Export (Aufgabenbetreff, Fälligkeitsdatum, Kategorien) oder „Aufgaben aktuell.xlsx“ dieser App. Vorher sehen Sie eine Vorschau.</span></span>${ic("pfeil", "pfeil")}</button>
    <input type="file" id="m-datei" accept=".xlsx" hidden>
    <button class="eintrag" id="m-abfall"><span class="e-text">Abfallkalender importieren (.ics)<span class="e-sub">Je Abfuhrtag eine Aufgabe am Vorabend um 19 Uhr mit Erinnerung, für Peter & Jana. Wer abhakt, wird vermerkt.</span></span>${ic("pfeil", "pfeil")}</button>
    <input type="file" id="m-abfall-datei" accept=".ics,text/calendar" hidden>
  </div>
  <div class="gruppe"><h2>Daten</h2>
    <div class="eintrag"><span class="e-text">Datei im OneDrive<span class="e-sub">${esc(CFG.datei)} · ${d.termine.length} Termine, ${d.aufgaben.length} Aufgaben</span></span></div>
    <button class="eintrag" id="m-laden"><span class="e-text">Neu laden</span>${ic("pfeil", "pfeil")}</button>
  </div>
  <div class="gruppe"><h2>Dieses Gerät</h2>
    <div class="seg-feld"><span class="lbl">Wer nutzt dieses Gerät? (Absender für Kommentare und Meldungen)</span><div class="segment" id="m-ich">${ICH.map((p) => `<button type="button" data-w="${p}" aria-pressed="${wer() === p}">${p}</button>`).join("")}</div></div>
  </div>
  <div class="gruppe"><h2>Darstellung</h2>
    <div class="seg-feld"><div class="segment" id="m-design">${[["dunkel", "Dunkel"], ["hell", "Hell"], ["automatisch", "Wie System"]].map(([w, t]) => `<button type="button" data-w="${w}" aria-pressed="${LS.get("design", "dunkel") === w}">${t}</button>`).join("")}</div></div>
  </div>
  <div class="gruppe"><h2>Konto</h2>
    <div class="eintrag"><span class="e-text">${esc(k?.name || "Angemeldet")}<span class="e-sub">${esc(k?.mail || "")}</span></span></div>
    <button class="eintrag gefahr" id="m-ab"><span class="e-text">Abmelden</span></button>
  </div>
  <p class="fuss">Kalender ${VERSION}</p>`;
}

/* ---------- Blätter ---------- */
const blattHtml = (titel, inhalt, leiste, formId = "bform") =>
  `<form class="blatt-form" id="${formId}" novalidate>
    <header class="blatt-titel"><h2 id="dlg-titel">${titel}</h2></header>
    <div class="blatt-inhalt">${inhalt}</div>
    <footer class="blatt-leiste">${leiste}</footer>
  </form>`;
function blattOeffnen(html, { dlg = $("#dlg"), klein = false } = {}) {
  dlg.className = "blatt" + (klein ? " klein" : "");
  dlg.innerHTML = html;
  $$("[data-zu]", dlg).forEach((b) => b.addEventListener("click", () => dlg.close()));
  if (!dlg.open) dlg.showModal();
  deutscheAnzeige(dlg);
  return dlg;
}
// C21: Datum/Uhrzeit immer deutsch lesbar – auch wenn das Gerät auf Englisch steht (Datumsauswahl bleibt nativ, Uhrzeit siehe uhrzeit.js, gespeichert bleibt ISO)
const WT_KURZ = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
function deText(inp) {
  const v = inp.value;
  if (!v) return inp.dataset.leer || "";
  if (inp.type === "date") { const [j, m, t] = v.split("-"); const w = new Date(+j, +m - 1, +t).getDay(); return `${WT_KURZ[w]}, ${t}.${m}.${j}`; }
  if (inp.type === "time") return v.slice(0, 5) + " Uhr";
  return "";
}
function deutscheAnzeige(dlg) {
  const felder = $$('input[type="date"], input[type="time"]', dlg);
  if (!felder.length) return;
  const paare = felder.map((inp) => {
    let sp = inp.nextElementSibling;
    if (!sp || !sp.classList.contains("de-wert")) { sp = document.createElement("span"); sp.className = "de-wert"; sp.setAttribute("aria-hidden", "true"); inp.after(sp); }
    return [inp, sp];
  });
  const auffrischen = () => paare.forEach(([inp, sp]) => { const t = deText(inp); if (sp.textContent !== t) sp.textContent = t; });
  auffrischen();
  dlg.addEventListener("input", auffrischen); dlg.addEventListener("change", auffrischen);
  // Werte, die per Code gesetzt werden (Sprachbefehl, Kurzeingabe), lösen kein Ereignis aus
  clearInterval(dlg._deTakt);
  dlg._deTakt = setInterval(() => { if (!dlg.open) { clearInterval(dlg._deTakt); return; } auffrischen(); }, 300);
}
const blattOffen = () => $("#dlg").open || $("#dlg2").open;
function frage(titel, text, { ja = "Ja" } = {}) {
  return new Promise((ok) => {
    const dlg = blattOeffnen(blattHtml(titel, `<p style="margin:4px 4px 8px;color:var(--text-2)">${esc(text)}</p>`,
      `<button type="button" class="knopf" data-zu>Abbrechen</button><button type="submit" class="knopf primaer">${esc(ja)}</button>`, "fform"), { dlg: $("#dlg2"), klein: true });
    let antwort = false;
    $("#fform").addEventListener("submit", (e) => { e.preventDefault(); antwort = true; dlg.close(); });
    dlg.addEventListener("close", () => ok(antwort), { once: true });
  });
}
const feld = (id, label, wert, extra = "") => `<div class="feld block"><label for="${id}">${label}</label><input id="${id}" value="${esc(wert ?? "")}" autocomplete="off" ${extra}></div>`;
const bereichListe = () => `<datalist id="bereiche">${alleBereiche().map((b) => `<option value="${esc(b)}">`).join("")}</datalist>`;
const personWahl = (id, wert) => `<div class="feld"><label for="${id}">Person</label><select id="${id}">${[["", "–"], ["Peter", "Peter"], ["Jana", "Jana"], ["Peter & Jana", "Peter & Jana"], ["Kinder", "Kinder"], ...kinder().map((k) => [k.name, k.name]), ["Familie", "Familie (alle)"]].map(([w, t]) => `<option value="${esc(w)}" ${wert === w ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></div>`;
const rhythmusFelder = (r) => `<div class="feld"><label for="r-einheit">Wiederholung</label><select id="r-einheit">${EINHEITEN.map(([w, t]) => `<option value="${w}" ${einheitWahl(r) === w ? "selected" : ""}>${t}</option>`).join("")}</select></div>
  <div class="feld" id="r-n-feld" ${r && !/^monat[36]$/.test(einheitWahl(r)) ? "" : "hidden"}><label for="r-n">Alle … (Intervall)</label><input id="r-n" type="number" min="1" max="99" inputmode="numeric" value="${r?.intervall || 1}"></div>`;
// Ende und ausgefallene Tage einer übernommenen Serie bleiben beim Bearbeiten erhalten, solange der Takt gleich ist (C189)
const rhythmusMitEnde = (neu, alt) => (neu && alt && neu.einheit === alt.einheit && neu.intervall === (alt.intervall || 1) ? { ...alt, ...neu } : neu);
function rhythmusLesen(dlg) {
  const e = $("#r-einheit", dlg).value;
  if (/^monat[36]$/.test(e)) return { einheit: "monat", intervall: +e.slice(5) };
  return e ? { einheit: e, intervall: Math.max(1, +$("#r-n", dlg).value || 1) } : null;
}
function rhythmusBinden(dlg) { $("#r-einheit", dlg).addEventListener("change", (e) => { $("#r-n-feld", dlg).hidden = !e.target.value || /^monat[36]$/.test(e.target.value); }); }

/* ---------- Ein Formular für alles ----------
   Ein Eintrag hat Datum, optional Uhrzeit, und den Schalter „Bleibt, bis abgehakt“.
   Mit Haken: gespeichert als Aufgabe (bleibt überfällig stehen). Ohne Haken: als Termin (verschwindet nach dem Tag).
   Die Datei behält beide Listen; so bleiben ältere Versionen, Excel-Sicherung und Rückimport gültig. */
// Spracheingabe über die Spracherkennung des Browsers (Chrome: Google-Spracherkennung). Ohne sie: Mikrofon der Tastatur.
const SPRACHE = window.SpeechRecognition || window.webkitSpeechRecognition;
const MIKRO_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0v-5a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v3.5M9 20.5h6"/></svg>`;
let blattAutoSprechen = false;
function zuhoeren(feld, fertig, knopf) {
  if (!SPRACHE) return;
  if (zuhoeren.r) { zuhoeren.r.stop(); return; }
  const r = new SPRACHE();
  r.lang = "de-DE"; r.interimResults = true; r.continuous = false;
  r.onresult = (e) => { feld.value = [...e.results].map((x) => x[0].transcript).join(" "); fertig(); };
  r.onerror = (e) => { if (e.error === "not-allowed") status("Mikrofon nicht erlaubt. In den Browser-Einstellungen für diese Seite freigeben.", true); else if (e.error !== "no-speech" && e.error !== "aborted") status("Spracherkennung: " + e.error, true); };
  r.onend = () => { zuhoeren.r = null; knopf?.classList.remove("an"); };
  try { r.start(); zuhoeren.r = r; knopf?.classList.add("an"); } catch { zuhoeren.r = null; }
}
const terminBlatt = (t, start) => eintragBlatt(t, false, null, start);
const aufgabeBlatt = (a) => eintragBlatt(a, true);
function eintragBlatt(x, istAufgabe = true, vorlage = null, start = "") {
  if (vorlage) x = null;   // C131: „Erneut anlegen“ aus dem Archiv – neuer Eintrag, vorausgefüllt
  const neu = !x;
  const tagVorschlag = aktuellerBereich() === "kalender" ? A.tag : "";
  x = x || vorlage || { titel: "", person: "", bereich: "", notiz: "", rhythmus: null };
  const datum = istAufgabe ? x.faellig || (neu ? tagVorschlag : "") : x.datum;
  const mehrOffen = !!(x.ort || x.notiz || x.ende || (x.erinnern != null && x.erinnern !== ""));
  const dlg = blattOeffnen(blattHtml(vorlage ? "Erneut anlegen" : neu ? "Neuer Eintrag" : istAufgabe ? "Aufgabe" : "Termin", `
    ${neu && !vorlage ? `<div id="e-ergaenzen">${ERGAENZEN.schalterHtml("Neuer Eintrag")}${ERGAENZEN.feldHtml()}</div>` : ""}
    <div id="e-neu-felder">
    ${neu && !vorlage ? `<div class="schnell">
      <input id="e-schnell" placeholder="Sagen oder schreiben: „Morgen 10 Uhr Zahnarzt für Jana“" autocomplete="off" enterkeyhint="done">
      ${SPRACHE ? `<button type="button" class="mikro" id="e-mikro" aria-label="Sprechen">${MIKRO_SVG}</button>` : ""}
    </div>` : ""}
    <div class="feldgruppe">
      ${feld("e-titel", "Was?", x.titel, 'required enterkeyhint="next"')}
      <div class="feld"><label for="e-datum">Datum</label><input type="date" id="e-datum" value="${esc(datum || "")}"></div>
      <div class="feld"><label for="e-von">Uhrzeit</label><input type="time" id="e-von" data-leer="Ganztägig" value="${esc(x.zeit || "")}"></div>
      <div class="feld" id="e-bis-feld" ${x.zeit ? "" : "hidden"}><label for="e-bis">Bis</label><input type="time" id="e-bis" data-leer="Ohne Ende" value="${esc(x.zeitEnde || "")}"></div>
      ${rhythmusFelder(x.rhythmus)}
    </div>
    <div class="seg-feld e-art-feld"><span class="lbl">${neu ? "Termin oder Aufgabe?" : "Art"}</span>
      <div class="segment" id="e-art" role="group" aria-label="Termin oder Aufgabe">
        <button type="button" data-w="termin" aria-pressed="${!neu && !istAufgabe}">Termin</button><button type="button" data-w="aufgabe" aria-pressed="${!neu && istAufgabe}">Aufgabe</button>
      </div>
      <span class="e-sub" id="e-haken-text"></span>
      <input type="checkbox" id="e-haken" hidden ${istAufgabe ? "checked" : ""}>
    </div>
    <div class="feldgruppe">
      ${personWahl("e-person", x.person)}
      ${feld("e-bereich", "Bereich", x.bereich, 'list="bereiche"')}
    </div>
    <details class="feldgruppe mehr-angaben" ${mehrOffen ? "open" : ""}><summary>Ort, Erinnerung, Notiz</summary>
      ${feld("e-ort", "Ort", x.ort)}
      <div class="feld" id="e-erinnern-feld"><label for="e-erinnern">Erinnerung aufs Handy</label><select id="e-erinnern">${ERINNERN.map(([w, t]) => `<option value="${w}" ${String(x.erinnern ?? "") === w ? "selected" : ""}>${t}</option>`).join("")}</select></div>
      <div class="feld" id="e-ende-feld"><label for="e-ende">Letzter Tag (mehrtägig)</label><input type="date" id="e-ende" value="${esc(x.ende || "")}"></div>
      <div class="feld block"><label for="e-notiz">Notiz</label><textarea id="e-notiz" rows="3">${esc(x.notiz || "")}</textarea></div>
    </details>
    <details class="feldgruppe mehr-angaben" id="e-anleitung-feld" ${x.anleitung ? "open" : ""}><summary>Anleitung (was, wo, wie)</summary>
      <div class="feld block"><label for="e-anleitung">Was ist wo und wie zu tun?</label><textarea id="e-anleitung" rows="5" placeholder="z. B. 1. Unterlagen aus Ordner … holen&#10;2. Formular … ausfüllen&#10;3. Ablage unter …">${esc(x.anleitung || "")}</textarea></div>
    </details>${bereichListe()}
    ${x.erledigt ? `<p class="vorschau">Erledigt am ${datumDe(x.erledigt)}.</p>` : ""}
    </div>
    <div id="e-unterlagen"></div>
    <button type="button" class="knopf anlage-neu" id="e-anlage">Datei oder E-Mail anhängen</button><input type="file" id="e-anlage-datei" multiple hidden>
    ${!neu && !istAufgabe ? `<button type="button" class="knopf anlage-neu" id="e-zur-aufgabe">Bestehende Aufgabe ergänzen</button>` : ""}
    <details class="feldgruppe mehr-angaben" id="e-ablage-feld" ${x.ablageOrdner?.id ? "open" : ""}><summary>Ablage nach dem Abhaken</summary>
      ${feld("e-ablage", "Eigener Ordner (leer = wie unter Mehr)", x.ablageOrdner?.id ? x.ablageOrdner.ordner : "", `placeholder="${esc(ABLAGE.einstellung()?.id ? ABLAGE.einstellung().ordner : "noch kein Ordner gewählt")}"`)}
    </details>
    ${!neu ? kommentarHtml(x) : ""}
    ${!neu && istAufgabe ? verlaufHtml(x.id) : ""}`,
    `${neu ? `<button type="button" class="knopf" data-zu>Abbrechen</button>` : `<button type="button" class="knopf" id="e-loeschen">Archivieren</button>`}
     ${!neu && istAufgabe ? `<button type="button" class="knopf" id="e-status">${x.erledigt ? "Wieder öffnen" : "Erledigt"}</button>` : ""}
     <button type="submit" class="knopf primaer" id="e-sichern">Sichern</button>`, "eform"));
  rhythmusBinden(dlg);
  if (!neu) kommentarBinden(dlg, x, istAufgabe);
  // Unterlagen (C157): beliebig viele; neue Dateien werden erst beim Sichern hochgeladen, ✕ löst nur die Verbindung
  let anlagen = unterlagen(x), neueDateien = [];
  const unterlagenZeigen = () => {
    const el = $("#e-unterlagen", dlg);
    el.innerHTML = anlagen.map((b, i) => bezugHtml(b, i, true)).join("") + neueDateien.map((f, i) => `<div class="bezug"><span class="bezug-text"><span class="lbl">Wird beim Sichern angehängt</span>${esc(f.name)}</span><button type="button" class="bezug-weg" data-neu-weg="${i}" aria-label="${esc(f.name)} entfernen">✕</button></div>`).join("");
    bezugBinden(el, anlagen);
    $$("[data-bezug-weg]", el).forEach((k) => k.addEventListener("click", () => { anlagen = anlagen.filter((_, i) => i !== +k.dataset.bezugWeg); unterlagenZeigen(); }));
    $$("[data-neu-weg]", el).forEach((k) => k.addEventListener("click", () => { neueDateien = neueDateien.filter((_, i) => i !== +k.dataset.neuWeg); unterlagenZeigen(); }));
  };
  unterlagenZeigen();
  $("#e-anlage", dlg).addEventListener("click", () => $("#e-anlage-datei", dlg).click());
  $("#e-anlage-datei", dlg).addEventListener("change", (e) => { neueDateien.push(...e.target.files); e.target.value = ""; unterlagenZeigen(); });
  $("#e-ablage-feld", dlg).addEventListener("toggle", (e) => { const f = $("#e-ablage", dlg); if (e.target.open && !f._baum) BAUM.anhaengen(f, f.closest(".feld")); });
  let ablageOrdner = x.ablageOrdner?.id ? x.ablageOrdner : null;
  // Vor dem Speichern: abweichenden Ordner prüfen, Dateien hochladen; false = abgebrochen
  const vorbereiten = async () => {
    const o = $("#e-ablage", dlg).value.trim();
    if (!o) ablageOrdner = null;
    else if (pfadSauber(o) !== ablageOrdner?.ordner) { const w = await ABLAGE.ordnerWaehlen(o); if (!w) return false; ablageOrdner = w; }
    if (neueDateien.length) status(`${neueDateien.length} Datei${neueDateien.length === 1 ? " wird" : "en werden"} hochgeladen …`);
    while (neueDateien.length) { anlagen.push(await ABLAGE.hochladen(neueDateien[0])); neueDateien.shift(); }
    return true;
  };
  // C204: statt eines neuen Eintrags eine bestehende Aufgabe ergänzen; schon Eingegebenes und Dateien gehen mit
  const erg = neu && !vorlage ? ERGAENZEN.binden($("#e-ergaenzen", dlg), {
    laden: async () => offeneAufgaben(), gezeichnet: () => deutscheAnzeige(dlg),
    suche: () => ({ stark: `${$("#e-titel", dlg).value} ${$("#e-schnell", dlg)?.value || ""}` }),
    text: () => [$("#e-titel", dlg).value.trim(), $("#e-notiz", dlg).value.trim()].filter(Boolean).join("\n"),
    geaendert: (an) => { $("#e-neu-felder", dlg).hidden = an; $("#e-ablage-feld", dlg).hidden = an; $("#e-sichern", dlg).textContent = an ? "Ergänzen" : "Sichern"; },
  }) : null;
  $("#e-zur-aufgabe", dlg)?.addEventListener("click", () => terminZurAufgabe(x, start));
  const sperren = (an) => $$(".blatt-leiste button", dlg).forEach((k) => { k.disabled = an; });
  const haken = $("#e-haken", dlg);
  let hakenGesetzt = !neu || !!vorlage;
  const anpassen = () => {
    const mitZeit = !!$("#e-von", dlg).value;
    $("#e-bis-feld", dlg).hidden = !mitZeit;
    $("#e-erinnern-feld", dlg).hidden = !mitZeit;
    $("#e-ende-feld", dlg).hidden = haken.checked;   // mehrtägig nur ohne Haken
    $$("#e-art [data-w]", dlg).forEach((b) => b.setAttribute("aria-pressed", String(hakenGesetzt && (b.dataset.w === "aufgabe") === haken.checked)));
    $("#e-haken-text", dlg).textContent = !hakenGesetzt ? "Bitte wählen."
      : haken.checked ? "Aufgabe: bleibt offen und wird überfällig, bis Sie sie abhaken."
      : "Termin: steht im Kalender und verschwindet nach dem Tag.";
  };
  $$("#e-art [data-w]", dlg).forEach((b) => b.addEventListener("click", () => { haken.checked = b.dataset.w === "aufgabe"; hakenGesetzt = true; anpassen(); }));
  haken.addEventListener("change", () => { hakenGesetzt = true; anpassen(); });
  $("#e-von", dlg).addEventListener("input", anpassen);
  UHRZEIT.anhaengen($("#e-von", dlg), () => ({ titel: "Uhrzeit", datum: $("#e-datum", dlg).value }));
  UHRZEIT.anhaengen($("#e-bis", dlg), () => ({ titel: "Bis", von: $("#e-von", dlg).value }));
  anpassen();
  // Schnelleingabe: Satz zerlegen und Felder füllen (alles im Gerät)
  const schnell = $("#e-schnell", dlg);
  if (schnell) {
    const fuellen = () => {
      const r = schnellLesen(schnell.value);
      const titel = $("#e-titel", dlg); titel.value = r.titel; titel.dispatchEvent(new Event("input"));
      if (r.datum) $("#e-datum", dlg).value = r.datum;
      $("#e-von", dlg).value = r.zeit; $("#e-bis", dlg).value = r.zeitEnde;
      if (r.person) $("#e-person", dlg).value = r.person;
      $("#r-einheit", dlg).value = einheitWahl(r.rhythmus); $("#r-n", dlg).value = r.rhythmus?.intervall || 1;
      $("#r-n-feld", dlg).hidden = !r.rhythmus;
      anpassen();
    };
    schnell.addEventListener("input", fuellen);
    schnell.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); schnell.blur(); } });
    $("#e-mikro", dlg)?.addEventListener("click", () => zuhoeren(schnell, fuellen, $("#e-mikro", dlg)));
    if (blattAutoSprechen) { blattAutoSprechen = false; schnell.focus(); if (SPRACHE) zuhoeren(schnell, fuellen, $("#e-mikro", dlg)); }
  }
  const werte = () => {
    const zeit = $("#e-von", dlg).value;
    const er = $("#e-erinnern", dlg).value;
    return { titel: $("#e-titel", dlg).value.trim(), datum: $("#e-datum", dlg).value, zeit, zeitEnde: zeit ? $("#e-bis", dlg).value : "",
      ende: haken.checked ? "" : $("#e-ende", dlg).value, ort: $("#e-ort", dlg).value.trim(), person: $("#e-person", dlg).value,
      bereich: $("#e-bereich", dlg).value.trim(), notiz: $("#e-notiz", dlg).value.trim(), anleitung: $("#e-anleitung", dlg).value.trim(), rhythmus: rhythmusMitEnde(rhythmusLesen(dlg), x.rhythmus),
      erinnern: zeit && er !== "" ? +er : null, mitHaken: haken.checked };
  };
  // Liefert [Text, Feld] zur ersten verletzten Pflichtangabe oder null
  const pruefen = (w) => {
    if (!hakenGesetzt) return ["Bitte wählen: Termin oder Aufgabe.", "#e-art button"];
    if (!w.titel) return ["Bitte eintragen, worum es geht.", "#e-titel"];
    if (!w.mitHaken && !w.datum) return ["Ein Termin braucht ein Datum.", "#e-datum"];
    if (w.rhythmus && !w.datum) return ["Für eine Wiederholung braucht es ein Datum.", "#e-datum"];
    if (w.ende && w.ende < w.datum) return ["Der letzte Tag liegt vor dem ersten.", "#e-ende"];
    if (w.zeitEnde && w.zeitEnde < w.zeit) return ["„Bis“ liegt vor der Uhrzeit.", "#e-bis"];
    return null;
  };
  const pflichtFehlt = ([text, feld]) => { $(feld, dlg)?.focus(); status(text, true); };
  // In die passende Liste schreiben; beim Umschalten wandert der Eintrag mit gleicher ID
  const ablegen = (d, w) => {
    const alt = neu ? null : (istAufgabe ? d.aufgaben : d.termine).find((y) => y.id === x.id);
    let anl = anlagen; ({ w, anlagen: anl } = ergaenzungBehalten(alt, x, w, anl));
    const basis = { id: alt?.id || uid(), angelegt: alt?.angelegt || new Date().toISOString(), von: alt?.von ?? wer(), ...(alt?.kommentare ? { kommentare: alt.kommentare } : {}), ...(alt?.ergaenzt ? { ergaenzt: alt.ergaenzt } : {}) };
    // „bezug“ bleibt die erste Unterlage (ältere Versionen, Excel), weitere stehen in „anlagen“
    const dazu = { bezug: anl[0], anlagen: anl.slice(1), ablageOrdner };
    const unterlagenIn = (y) => { for (const [k, v] of Object.entries(dazu)) { if (v && (!Array.isArray(v) || v.length)) y[k] = v; else delete y[k]; } return y; };
    const gemeinsam = { titel: w.titel, zeit: w.zeit, zeitEnde: w.zeitEnde, ort: w.ort, person: w.person, bereich: w.bereich, notiz: w.notiz, anleitung: w.anleitung, rhythmus: w.rhythmus, erinnern: w.erinnern };
    if (alt && istAufgabe === w.mitHaken) {
      Object.assign(alt, gemeinsam, w.mitHaken ? { faellig: w.datum } : { datum: w.datum, ende: w.ende });
      unterlagenIn(alt);
      return;
    }
    if (alt) {
      if (istAufgabe) d.aufgaben = d.aufgaben.filter((y) => y.id !== x.id); else d.termine = d.termine.filter((y) => y.id !== x.id);
    }
    if (w.mitHaken) d.aufgaben.push(unterlagenIn({ ...basis, ...gemeinsam, faellig: w.datum, erledigt: null }));
    else d.termine.push(unterlagenIn({ ...basis, ...gemeinsam, datum: w.datum, ende: w.ende }));
  };
  $("#e-loeschen", dlg)?.addEventListener("click", async () => {
    if (!(await frage("Archivieren?", `„${x.titel}“${x.rhythmus ? " mit allen Wiederholungen" : ""} verschwindet aus der Liste und bleibt im Archiv – mit Anleitung, Wiederholung und allen Angaben. Unter Mehr → Archiv lässt es sich wiederherstellen oder erneut anlegen.`, { ja: "Archivieren" }))) return;
    try {
      let aid = null;
      await speichern((d) => {
        const l = istAufgabe ? d.aufgaben : d.termine, i = l.findIndex((y) => y.id === x.id);
        if (i < 0) return;
        aid = archivAblegen(d, l[i], istAufgabe ? "aufgabe" : "termin", "archiviert").id;
        l.splice(i, 1);
      });
      dlg.close(); status("Archiviert", false, aid && { label: "Rückgängig", fn: () => archivZurueck(aid, true) }); render();
    } catch (e) { fehler(e); }
  });
  $("#e-status", dlg)?.addEventListener("click", async () => {
    const w = werte(), f = pruefen(w);
    if (f) { pflichtFehlt(f); return; }
    sperren(true);
    try {
      if (!(await vorbereiten())) return;
      if (x.erledigt) { await speichern((d) => { ablegen(d, w); const y = d.aufgaben.find((z) => z.id === x.id); if (y) y.erledigt = null; }); status("Wieder offen"); }
      else { await speichern((d) => ablegen(d, w)); if (w.mitHaken) await erledigen(x.id); }
      dlg.close(); render();
    } catch (e) { fehler(e); } finally { sperren(false); }
  });
  $("#eform").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (erg?.aktiv()) {
      const r = erg.lesen(); if (!r) return;
      if (!r.text && !r.datum && !neueDateien.length && !anlagen.length) { status("Bitte Text, neues Datum oder eine Datei angeben.", true); $(".eg-text", dlg)?.focus(); return; }
      sperren(true);
      try { if (await vorbereiten()) { await aufgabeErgaenzen(r, anlagen); dlg.close(); render(); } }
      catch (err) { fehler(err); if (err.neuWaehlen) erg.laden(); } finally { sperren(false); }
      return;
    }
    const w = werte(), f = pruefen(w);
    if (f) { pflichtFehlt(f); return; }
    sperren(true);
    try {
      if (!(await vorbereiten())) return;
      await speichern((d) => ablegen(d, w));
      dlg.close();
      if (neu || w.person !== x.person) {
        const an = beteiligte({ von: neu ? wer() : x.von, person: w.person });
        const wann = w.datum ? ` · ${wochentag(w.datum)} ${datumDe(w.datum)}${w.zeit ? " " + w.zeit : ""}` : "";
        melden(an, `${w.mitHaken ? "Neue Aufgabe" : "Neuer Termin"} von ${wer() || "?"}: ${w.titel}${wann}`, w.mitHaken ? "meldung.aufgabe" : "meldung.termin");
      }
      if (w.datum && aktuellerBereich() === "kalender") { A.tag = w.datum; A.monat = w.datum.slice(0, 7); }
      status(w.mitHaken ? "Gesichert · bleibt, bis abgehakt" : "Gesichert");
      render();
    } catch (err) { fehler(err); } finally { sperren(false); }
  });
}
// C204: Ergänzung aus dem Kalender selbst, sofort gespeichert. Ist die Aufgabe inzwischen weg, wird neu gewählt
async function aufgabeErgaenzen(r, dazu) {
  const e = ERGAENZEN.eintrag(r, { unterlagen: dazu });
  const stand = await speichern((d) => ergaenzungAnwenden(d, e));
  if (stand.art === "offen") throw Object.assign(new Error(`„${r.titel}“ ${stand.text}. Bitte neu wählen.`), { neuWaehlen: true });
  if (r.datum && aktuellerBereich() === "kalender") { A.tag = r.datum; A.monat = r.datum.slice(0, 7); }
  status(`„${r.titel}“ ergänzt${r.datum ? ` · fällig ${ERGAENZEN.lesbar(r.datum)}` : ""}`);
}
// Aus einem Termin: Bezeichnung, Tag und Unterlagen gehen an die Aufgabe, der Termin bleibt unverändert
function terminZurAufgabe(t, start) {
  const tag = start || t.datum, tage = t.ende && t.ende > t.datum ? (zuDatum(t.ende) - zuDatum(t.datum)) / 864e5 : 0;
  const wann = `${ERGAENZEN.lesbar(tag)}${tage ? ` bis ${ERGAENZEN.lesbar(plusTage(tag, tage))}` : ""}${t.zeit ? `, ${t.zeit}${t.zeitEnde ? "–" + t.zeitEnde : ""} Uhr` : ""}`;
  const n = unterlagen(t).length;
  const dlg = blattOeffnen(blattHtml("Aufgabe ergänzen", `<p class="vorschau" style="margin:0 4px 10px">Aus dem Termin „${esc(t.titel)}“${n ? ` mit ${n === 1 ? "1 Unterlage" : n + " Unterlagen"}` : ""}. Der Termin bleibt unverändert.</p>
    <div class="feldgruppe" id="ta-feld">${ERGAENZEN.feldHtml()}</div>`,
    `<button type="button" class="knopf" data-zu>Abbrechen</button><button type="submit" class="knopf primaer">Ergänzen</button>`, "taform"), { dlg: $("#dlg2") });
  const erg = ERGAENZEN.binden($("#ta-feld", dlg), { immer: true, laden: async () => offeneAufgaben(), gezeichnet: () => deutscheAnzeige(dlg),
    suche: () => ({ stark: t.titel, schwach: `${t.notiz || ""} ${t.ort || ""} ${t.bereich || ""}` }), text: () => `Termin „${t.titel}“ am ${wann}${t.ort ? `, ${t.ort}` : ""}` });
  $("#taform", dlg).addEventListener("submit", async (e) => {
    e.preventDefault();
    const r = erg.lesen(); if (!r) return;
    if (!r.text && !r.datum && !n) { status("Bitte Text oder neues Datum angeben.", true); return; }
    const knopf = $("button[type=submit]", dlg); knopf.disabled = true;
    try { await aufgabeErgaenzen(r, unterlagen(t)); dlg.close(); render(); } catch (err) { fehler(err); if (err.neuWaehlen) erg.laden(); } finally { knopf.disabled = false; }
  });
}
function kommentarHtml(x) {
  const k = x.kommentare || [];
  return `<div class="gruppen-titel">Kommentare</div>
    <div class="feldgruppe kommentare">
      ${k.map((c) => `<div class="kommentar"><span class="k-kopf"><i class="t-punkt" style="--pf:${personFlaeche(c.von)}"></i>${esc(c.von || "?")} · ${esc(new Date(c.am).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }))}</span><span class="k-text">${esc(c.text)}</span></div>`).join("")}
      <div class="kommentar-neu"><textarea id="k-text" rows="2" placeholder="${wer() ? "Kommentar schreiben" : "Kommentar (vorher unter Mehr wählen, wer Sie sind)"}"></textarea>
      <button type="button" class="knopf knopf-klein" id="k-senden">Senden</button></div>
    </div>`;
}
function kommentarBinden(dlg, x, istAufgabe) {
  $("#k-senden", dlg).addEventListener("click", async () => {
    const text = $("#k-text", dlg).value.trim();
    if (!text) { $("#k-text", dlg).focus(); status("Bitte zuerst einen Kommentar schreiben.", true); return; }
    if (!wer()) { ichWaehlen(); return; }
    const c = { von: wer(), am: new Date().toISOString(), text };
    try {
      await speichern((d) => { const y = (istAufgabe ? d.aufgaben : d.termine).find((z) => z.id === x.id); if (y) (y.kommentare = y.kommentare || []).push(c); });
      x.kommentare = [...(x.kommentare || []), c];
      $(".kommentare", dlg).outerHTML = kommentarHtml(x).replace(/^[\s\S]*?(<div class="feldgruppe kommentare">)/, "$1");
      kommentarBinden(dlg, x, istAufgabe);
      melden(beteiligte(x), `${wer()} zu „${x.titel}“: ${text}`, "meldung.kommentar");
      render();
    } catch (e) { fehler(e); }
  });
}
function verlaufHtml(id) {
  const v = (S.daten.verlauf || []).filter((x) => x.id === id).slice(-5).reverse();
  return v.length ? `<div class="gruppen-titel">Zuletzt erledigt</div><div class="feldgruppe">${v.map((x) => `<div class="feld"><span class="lbl">${datumDe(x.am)}</span><span class="wert">${x.faellig ? "fällig war " + datumDe(x.faellig) : ""}${x.wer ? " · " + esc(x.wer) : ""}</span></div>`).join("")}</div>` : "";
}

/* ---------- Aufgabe lesen (C206) ----------
   Tippen auf eine Aufgabe zeigt sie zum Lesen; „Bearbeiten“ öffnet das Formular (eintragBlatt). Öffnen und Schließen speichert nichts.
   angabe und langText nutzt auch das Archiv; bei angabe kommt der Wert schon mit esc() herein. */
const angabe = (l, w) => (w ? `<div class="feld"><span class="lbl">${l}</span><span class="wert">${w}</span></div>` : "");
const langText = (titel, text) => (text ? `<div class="gruppen-titel">${titel}</div><div class="feldgruppe"><p class="ar-text">${esc(text)}</p></div>` : "");
function aufgabeAnsicht(id) {
  // Immer den aktuellen Stand nehmen: ein Kommentar speichert und lädt dabei womöglich neu
  const aktuell = () => S.daten.aufgaben.find((y) => y.id === id), x = aktuell();
  if (!x) { status("Diese Aufgabe gibt es nicht mehr.", true); render(); return; }
  const dateien = unterlagen(x);
  const angaben = [
    angabe("Fällig", x.faellig ? `<span class="${!x.erledigt && x.faellig < heute() ? "neg" : ""}">${wochentag(x.faellig)} ${datumDe(x.faellig)}${x.zeit ? `, ${esc(x.zeit)}${x.zeitEnde ? "–" + esc(x.zeitEnde) : ""} Uhr` : ""}</span>` : ""),
    angabe("Erledigt", x.erledigt ? datumDe(String(x.erledigt).slice(0, 10)) : ""),
    angabe("Wiederholung", x.rhythmus ? esc(rhythmusText(x.rhythmus)) : ""),
    angabe("Person", esc(x.person || "")), angabe("Bereich", esc(x.bereich || "")), angabe("Ort", esc(x.ort || "")),
  ].join("");
  const dlg = blattOeffnen(blattHtml("Aufgabe", `
    <h3 class="la-titel" tabindex="-1" autofocus>${esc(x.titel)}</h3>
    ${angaben ? `<div class="feldgruppe">${angaben}</div>` : ""}
    ${langText("Notiz", x.notiz)}
    ${langText("Anleitung", x.anleitung)}
    ${dateien.length ? `<div class="gruppen-titel">Unterlagen${dateien.length > 1 ? ` (${dateien.length})` : ""}</div>${dateien.map((b, i) => bezugHtml(b, i)).join("")}` : ""}
    ${kommentarHtml(x)}
    <button type="button" class="knopf gefahr" id="la-loeschen">Aufgabe löschen</button>`,
    `<button type="button" class="knopf" data-zu>Schließen</button>
     <button type="button" class="knopf" id="la-bearbeiten">Bearbeiten</button>
     <button type="button" class="knopf primaer" id="la-status">${x.erledigt ? "Wieder öffnen" : "Erledigt"}</button>`, "laform"));
  $("#laform", dlg).addEventListener("submit", (e) => e.preventDefault());
  bezugBinden(dlg, dateien);
  kommentarBinden(dlg, x, true);
  $("#la-bearbeiten", dlg).addEventListener("click", () => {
    const a = aktuell(), angefangen = $("#k-text", dlg).value;
    if (!a) { dlg.close(); status("Diese Aufgabe gibt es nicht mehr.", true); render(); return; }
    aufgabeBlatt(a);
    $("#k-text", dlg).value = angefangen;   // ein noch nicht gesendeter Kommentar geht mit ins Formular
  });
  $("#la-loeschen", dlg).addEventListener("click", () => aufgabeLoeschen(id, dlg));
  $("#la-status", dlg).addEventListener("click", async () => {
    const knoepfe = $$(".blatt-leiste button, #la-loeschen", dlg);
    knoepfe.forEach((k) => { k.disabled = true; });
    try {
      if (x.erledigt) { await speichern((d) => { const y = d.aufgaben.find((z) => z.id === id); if (y) y.erledigt = null; }); status("Wieder offen"); }
      else await erledigen(id);
      dlg.close(); render();
    } catch (e) { fehler(e); } finally { knoepfe.forEach((k) => { k.disabled = false; }); }
  });
}

/* C258: Versehentlich angelegte Aufgabe endgültig löschen, ohne Archiv. Nur nach Rückfrage; „Rückgängig“ legt sie unverändert zurück.
   Frühere Erledigungen (Verlauf, Archiv) und Dateien im OneDrive bleiben. */
async function aufgabeLoeschen(id, dlg) {
  const x = S.daten.aufgaben.find((y) => y.id === id);
  if (!x) { dlg.close(); status("Diese Aufgabe gibt es nicht mehr.", true); render(); return; }
  const n = unterlagen(x).length;
  if (!(await frage("Aufgabe löschen?", `„${x.titel}“${x.rhythmus ? " mit allen Wiederholungen" : ""} wird endgültig gelöscht und kommt nicht ins Archiv.${n ? " Angehängte Dateien bleiben im OneDrive." : ""}`, { ja: "Löschen" }))) return;
  const knoepfe = $$(".blatt-leiste button, #la-loeschen", dlg);
  knoepfe.forEach((k) => { k.disabled = true; });
  try {
    const alt = await speichern((d) => {
      const i = d.aufgaben.findIndex((y) => y.id === id);
      return i < 0 ? null : JSON.parse(JSON.stringify(d.aufgaben.splice(i, 1)[0]));
    });
    dlg.close(); render();
    status(alt ? "Gelöscht" : "Diese Aufgabe gibt es nicht mehr.", !alt, alt && { label: "Rückgängig", fn: () => loeschenZurueck(alt) });
  } catch (e) { fehler(e); } finally { knoepfe.forEach((k) => { k.disabled = false; }); }
}
async function loeschenZurueck(alt) {
  try {
    await speichern((d) => { if (!d.aufgaben.some((y) => y.id === alt.id)) d.aufgaben.push(alt); });
    render(); status("Rückgängig gemacht");
  } catch (e) { fehler(e); }
}

// Erledigen: wiederkehrend → nächste Fälligkeit, sonst aus der Liste ins Archiv (C131). Jede Erledigung landet
// im Verlauf und als vollständige Kopie mit Wer und Wann im Archiv.
// aus = Eingangsdatei und Platz darin (Haken von Startseite oder Sprache, C39): Steht sie schon im Verlauf, hat ein anderes Gerät sie übernommen.
// Ohne diese Prüfung im Mutator rückte eine Wiederholung bei zwei Geräten gleichzeitig um zwei Termine weiter.
let letzteMeldung = null;
async function erledigen(id, aus = "") {
  let alt = null, eintrag = null, aid = null;
  const naechste = await speichern((d) => {
    alt = eintrag = aid = null;   // zweiter Anlauf nach Konflikt beginnt von vorn
    if (aus && (d.verlauf || []).some((v) => v.aus === aus)) return undefined;
    const i = d.aufgaben.findIndex((x) => x.id === id), a = d.aufgaben[i];
    if (!a || a.erledigt) return undefined;
    alt = JSON.parse(JSON.stringify(a)); eintrag = { titel: a.titel, von: a.von, person: a.person };
    d.verlauf = d.verlauf || [];
    d.verlauf.push({ id: a.id, titel: a.titel, faellig: a.faellig || "", am: heute(), wer: wer(), ...(aus ? { aus } : {}) });
    if (d.verlauf.length > 3000) d.verlauf = d.verlauf.slice(-3000);
    const n = naechsteFaelligkeit(a);
    aid = archivAblegen(d, a, "aufgabe", "erledigt", { erledigt: heute() }).id;
    if (n) { a.faellig = n; return n; }
    d.aufgaben.splice(i, 1);
    return null;
  });
  if (!eintrag) return;   // inzwischen woanders erledigt
  letzteMeldung = melden(beteiligte(eintrag), `${wer() || "Jemand"} hat erledigt: ${eintrag.titel}`, "meldung.erledigt");
  status(naechste ? `Erledigt · nächste Fälligkeit ${wochentag(naechste)} ${datumDe(naechste)}` : "Erledigt", false,
    alt && { label: "Rückgängig", fn: () => rueckgaengig(id, alt, aid) });
  ABLAGE.bald(11e3);   // C157: nach der Frist für „Rückgängig“ im OneDrive ablegen
}
// Abhaken zurücknehmen: alter Stand der Aufgabe, letzter Verlaufseintrag entfällt
async function rueckgaengig(id, alt, aid) {
  try {
    await speichern((d) => {
      const ai = (d.archiv || []).findIndex((e) => e.id === aid);
      if (ai >= 0) d.archiv.splice(ai, 1);   // Versehen: der Archiveintrag von eben entfällt
      const a = d.aufgaben.find((x) => x.id === id);
      if (a) { a.faellig = alt.faellig; a.erledigt = alt.erledigt; } else d.aufgaben.push(alt);
      const i = (d.verlauf || []).map((v) => v.id).lastIndexOf(id);
      if (i >= 0) d.verlauf.splice(i, 1);
    });
    render(); status("Rückgängig gemacht");
  } catch (e) { fehler(e); }
}

/* ---------- Archiv (C131) ---------- */
function archivBlatt() {
  let filter = "alle", suche = "";
  const dlg = blattOeffnen(blattHtml("Archiv", `
    <p class="hinweis" style="margin:0 4px 8px">Abgehakte und archivierte Einträge bleiben hier mit Wer und Wann, Anleitung und Wiederholung.</p>
    <ul class="liste" id="ar-liste"></ul>`, `<div class="ar-unten"><div class="segment" id="ar-filter" role="group" aria-label="Archiv filtern">${[["alle", "Alle"], ["erledigt", "Erledigt"], ["archiviert", "Archiviert"]].map(([w, t]) => `<button type="button" data-w="${w}" aria-pressed="${w === filter}">${t}</button>`).join("")}</div><div class="filter"><input type="search" id="ar-suche" placeholder="Im Archiv suchen" aria-label="Im Archiv suchen" autocomplete="off"></div></div><button type="button" class="knopf primaer" data-zu>Schließen</button>`, "arform"));
  const zeichnen = () => {
    const q = suche.toLowerCase();
    const l = archivListe().filter((e) => filter === "alle" || e.grund === filter)
      .filter((e) => !q || [e.eintrag?.titel, e.eintrag?.notiz, e.eintrag?.anleitung, e.eintrag?.bereich, e.eintrag?.person, e.wer].some((v) => String(v || "").toLowerCase().includes(q)))
      .slice().sort((a, b) => String(b.am).localeCompare(String(a.am)));
    $("#ar-liste", dlg).innerHTML = l.length ? l.slice(0, 300).map(archivZeile).join("") : `<li><p class="leer">${archivListe().length ? "Nichts für diesen Filter." : "Das Archiv ist noch leer."}</p></li>`;
    $$("[data-archiv]", dlg).forEach((b) => b.addEventListener("click", () => archivDetail(b.dataset.archiv)));
  };
  $("#ar-suche", dlg).addEventListener("input", (e) => { suche = e.target.value; zeichnen(); });
  $$("#ar-filter [data-w]", dlg).forEach((b) => b.addEventListener("click", () => { filter = b.dataset.w; $$("#ar-filter [data-w]", dlg).forEach((y) => y.setAttribute("aria-pressed", String(y === b))); zeichnen(); }));
  $("#arform", dlg).addEventListener("submit", (e) => e.preventDefault());
  zeichnen();
}
function archivZeile(e) {
  const x = e.eintrag || {};
  return `<li><button type="button" class="zeile" data-archiv="${esc(e.id)}"><span class="zeile-haupt"><span class="zeile-titel${e.grund === "erledigt" ? " erledigt" : ""}">${esc(x.titel || "(ohne Titel)")}</span>
    <span class="zeile-sub"><span>${e.grund === "erledigt" ? "erledigt" : "archiviert"} ${esc(amText(e.am))}${e.wer ? " · " + esc(e.wer) : ""}</span>${e.art === "termin" ? "<span>Termin</span>" : ""}${x.rhythmus ? `<span class="wdh">${ic("wieder")}${esc(rhythmusText(x.rhythmus))}</span>` : ""}${x.anleitung ? `<span class="chip chip-bezug">Anleitung</span>` : ""}${e.zurueck ? "<span>wiederhergestellt</span>" : ""}</span></span>${ic("pfeil", "pfeil")}</button></li>`;
}
function archivDetail(aid) {
  const e = archivListe().find((y) => y.id === aid);
  if (!e) return;
  const x = e.eintrag || {}, istA = e.art !== "termin";
  const aktiv = (istA ? S.daten.aufgaben : S.daten.termine).some((y) => y.id === e.ref);
  const tag = istA ? x.faellig : x.datum;
  const dlg = blattOeffnen(blattHtml(e.grund === "erledigt" ? "Erledigt" : "Archiviert", `
    <div class="feldgruppe">
      ${angabe("Was", esc(x.titel || ""))}
      ${angabe(e.grund === "erledigt" ? "Erledigt" : "Archiviert", esc(amText(e.am)) + (e.wer ? " · " + esc(e.wer) : ""))}
      ${angabe(istA ? "Fällig war" : "Datum", tag ? `${wochentag(tag)} ${datumDe(tag)}${x.zeit ? ", " + esc(x.zeit) : ""}` : "")}
      ${angabe("Wiederholung", x.rhythmus ? esc(rhythmusText(x.rhythmus)) : "")}
      ${angabe("Person", esc(x.person || ""))}
      ${angabe("Bereich", esc(x.bereich || ""))}
      ${angabe("Ort", esc(x.ort || ""))}
      ${angabe("Angelegt", x.angelegt ? esc(amText(x.angelegt)) + (x.von ? " · " + esc(x.von) : "") : "")}
      ${e.zurueck ? angabe("Wiederhergestellt", esc(amText(e.zurueck.am)) + (e.zurueck.wer ? " · " + esc(e.zurueck.wer) : "")) : ""}
    </div>
    ${langText("Anleitung", x.anleitung)}
    ${langText("Notiz", x.notiz)}
    ${unterlagen(x).map((b, i) => bezugHtml(b, i)).join("")}
    ${ABLAGE.detailHtml(e)}
    ${(x.kommentare || []).length ? `<div class="gruppen-titel">Kommentare</div><div class="feldgruppe kommentare">${x.kommentare.map((c) => `<div class="kommentar"><span class="k-kopf">${esc(c.von || "?")} · ${esc(amText(c.am))}</span><span class="k-text">${esc(c.text)}</span></div>`).join("")}</div>` : ""}
    ${aktiv ? `<p class="hinweis">${istA ? "Diese Aufgabe" : "Dieser Termin"} ist noch aktiv${x.rhythmus ? " (Wiederholung läuft weiter)" : ""}. Wiederherstellen ist daher nicht nötig.</p>` : ""}`,
    `<button type="button" class="knopf" id="ar-zurueck">Zurück</button>
     <button type="button" class="knopf" id="ar-neu">Erneut anlegen</button>
     <button type="button" class="knopf primaer" id="ar-wieder" ${aktiv ? "disabled" : ""}>Wieder&shy;herstellen</button>`, "ardform"));
  bezugBinden(dlg, unterlagen(x));
  $("#ar-ablage", dlg)?.addEventListener("click", () => onedriveOeffnen(() => webAdresse(e.ablage.id)));
  $("#ardform", dlg).addEventListener("submit", (ev) => ev.preventDefault());
  $("#ar-zurueck", dlg).addEventListener("click", archivBlatt);
  $("#ar-wieder", dlg).addEventListener("click", async () => { await archivZurueck(aid, false); dlg.close(); });
  $("#ar-neu", dlg).addEventListener("click", () => {
    const h = heute(), v = JSON.parse(JSON.stringify(x));
    for (const k of ["id", "angelegt", "von", "erledigt", "kommentare", "quelle", "abfuhr", "zuruf"]) delete v[k];
    if (istA) v.faellig = v.faellig && v.faellig >= h ? v.faellig : v.rhythmus ? h : "";
    else if (!v.datum || v.datum < h) { v.ende = ""; v.datum = h; }
    eintragBlatt(null, istA, v);
    status("Vorlage aus dem Archiv – bitte Datum prüfen und sichern");
  });
}
// Wiederherstellen: Eintrag zurück in die Liste. Der Archiveintrag bleibt (mit Vermerk) – außer bei „Rückgängig“ direkt nach dem Archivieren.
async function archivZurueck(aid, entfernen) {
  try {
    let ok = false;
    await speichern((d) => {
      const i = (d.archiv || []).findIndex((y) => y.id === aid), e = d.archiv?.[i];
      if (!e) return;
      const l = e.art === "termin" ? d.termine : d.aufgaben;
      if (l.some((y) => y.id === e.ref)) return;
      const neu = JSON.parse(JSON.stringify(e.eintrag));
      if (e.art !== "termin") neu.erledigt = null;
      l.push(neu); ok = true;
      if (entfernen) d.archiv.splice(i, 1); else e.zurueck = { am: new Date().toISOString(), wer: wer() || "" };
    });
    status(ok ? "Wiederhergestellt" : "Ist bereits aktiv", !ok); render();
  } catch (err) { fehler(err); }
}

/* ---------- Export und Import ---------- */
function herunterladen(inhalt, name, typ) {
  const url = URL.createObjectURL(new Blob([inhalt], { type: typ }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a); a.click(); setTimeout(() => a.remove(), 1000);
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
async function jetztExportieren(knopf) {
  knopf.disabled = true;
  try {
    const { ics, xlsx } = await exportSchreiben(false);
    LS.set("exportAktuell", new Date().toISOString());
    const tag = heute();
    herunterladen(ics, `${tag} Rueb Kalender.ics`, ICS_TYP);
    herunterladen(xlsx, `${tag} Rueb Aufgaben.xlsx`, XLSX_TYP);
    status("Exportiert: im OneDrive und als Download");
    render();
  } catch (e) { fehler(e); } finally { knopf.disabled = false; }
}
// Einzelne Kalender (C92): Auswahl, dann Download je Kalender
function kalenderWahl() {
  const d = S.daten;
  const zeilen = alleKalender(d).map((k) => { const n = kalenderAnzahl(d, k.id);
    return `<button type="button" class="eintrag" data-kal="${esc(k.id)}" ${n ? "" : "disabled"}><span class="e-text"><i class="t-punkt" style="--pf:${k.flaeche}"></i>${esc(k.name)}<span class="e-sub">${n} Eintr${n === 1 ? "ag" : "äge"}</span></span>${ic("pfeil", "pfeil")}</button>`; }).join("");
  const dlg = blattOeffnen(blattHtml("Kalender exportieren", `
    <p class="vorschau">Tippen Sie einen Kalender an: Die .ics-Datei wird heruntergeladen. Öffnen Sie sie auf dem Gerät, wird der Kalender dort mit seinem Namen angelegt (iPhone/iPad: Datei antippen → „Alle hinzufügen“; Android: mit Google Kalender öffnen; PC: in Outlook öffnen).</p>
    <div class="gruppe">${zeilen}<button type="button" class="eintrag" data-kal=""><span class="e-text">Alle zusammen<span class="e-sub">Ein Kalender „Rüb Kalender“ mit allem</span></span>${ic("pfeil", "pfeil")}</button></div>`, `<button type="button" class="knopf" data-zu>Schließen</button>`));
  dlg.querySelectorAll("[data-kal]").forEach((b) => b.addEventListener("click", () => {
    const id = b.dataset.kal, kal = alleKalender(S.daten).find((k) => k.id === id);
    herunterladen(icsText(S.daten, id || undefined), `${kal ? kalenderDateiname(kal) : "Rueb Kalender"}.ics`, ICS_TYP);
    status(`Exportiert: ${kal ? kal.name : "alle Kalender"}`);
  }));
}
async function importieren(datei) {
  try {
    const zeilen = await xlsxLesen(await datei.arrayBuffer(), "Aufgaben");
    const neu = aufgabenAusZeilen(zeilen);
    if (!neu.length) { status("Keine Aufgaben in der Datei gefunden.", true); return; }
    const schluessel = (a) => `${a.titel.toLowerCase()}|${a.faellig}`;
    const vorhanden = new Set(S.daten.aufgaben.map(schluessel)), ids = new Set(S.daten.aufgaben.map((a) => a.id));
    const doppelt = neu.filter((a) => vorhanden.has(schluessel(a)) || ids.has(a.id));
    const rein = neu.filter((a) => !doppelt.includes(a));
    const zeilenHtml = rein.slice(0, 200).map((a) => `<tr><td>${esc(a.titel)}<small>${esc([a.bereich, a.person].filter(Boolean).join(" · "))}</small></td><td>${esc(rhythmusText(a.rhythmus))}</td><td>${datumDe(a.faellig)}</td></tr>`).join("");
    const dlg = blattOeffnen(blattHtml("Import – Vorschau", `
      <p class="vorschau">${rein.length} Aufgabe${rein.length === 1 ? "" : "n"} werden übernommen${doppelt.length ? `, ${doppelt.length} sind schon vorhanden und werden übersprungen` : ""}. Der Rhythmus aus dem Titel (z. B. „Jahr (jedes 2.)“) wird zur echten Wiederholung.</p>
      <div class="tabelle-rahmen"><table class="vorschau-tabelle"><thead><tr><th>Aufgabe</th><th>Wiederholung</th><th>Fällig</th></tr></thead><tbody>${zeilenHtml}</tbody></table></div>`,
      `<button type="button" class="knopf" data-zu>Abbrechen</button><button type="submit" class="knopf primaer" ${rein.length ? "" : "disabled"}>${rein.length} übernehmen</button>`, "iform"));
    $("#iform").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await speichern((d) => { d.aufgaben.push(...rein.map((a) => ({ ...a, angelegt: new Date().toISOString(), von: wer() }))); });
        dlg.close(); status(`${rein.length} Aufgaben importiert`); location.hash = "#aufgaben"; render();
      } catch (err) { fehler(err); }
    });
  } catch (e) { fehler(e); }
}

// Abfallkalender (C11): nur künftige Abfuhrtage, schon vorhandene werden übersprungen
async function abfallImportieren(datei, { text, quelle, stumm = false } = {}) {
  try {
    const h = heute();
    const neu = abfallAusIcs(text ?? await datei.text()).filter((a) => a.faellig >= h);
    if (!neu.length) { if (!stumm) status("Keine künftigen Abfuhrtermine in der Datei gefunden.", true); return; }
    const ids = new Set(S.daten.aufgaben.map((a) => a.id));
    const rein = neu.filter((a) => !ids.has(a.id)), doppelt = neu.length - rein.length;
    if (stumm && !rein.length) return;
    const zeilenHtml = rein.slice(0, 200).map((a) => `<tr><td>${esc(a.titel)}</td><td>${wochentag(a.faellig)} ${datumDe(a.faellig)}, 19 Uhr</td></tr>`).join("");
    const dlg = blattOeffnen(blattHtml("Abfallkalender – Vorschau", `
      ${quelle ? `<p class="vorschau">Im OneDrive liegt „${esc(quelle)}“.</p>` : ""}
      <p class="vorschau">${rein.length} Erinnerung${rein.length === 1 ? "" : "en"} am Vorabend werden angelegt${doppelt ? `, ${doppelt} sind schon vorhanden` : ""}.</p>
      <div class="tabelle-rahmen"><table class="vorschau-tabelle"><thead><tr><th>Aufgabe</th><th>Wann</th></tr></thead><tbody>${zeilenHtml}</tbody></table></div>`,
      `<button type="button" class="knopf" ${quelle ? "id=\"abfall-spaeter\"" : "data-zu"}>${quelle ? "Später" : "Abbrechen"}</button><button type="submit" class="knopf primaer" ${rein.length ? "" : "disabled"}>${rein.length} übernehmen</button>`, "aform"));
    // „Später“: eine Woche nicht mehr fragen; über Mehr → Abfallkalender jederzeit möglich
    $("#abfall-spaeter", dlg)?.addEventListener("click", () => { LS.set("abfallSpaeter", plusTage(h, 7)); dlg.close(); });
    $("#aform").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await speichern((d) => { const da = new Set(d.aufgaben.map((a) => a.id)); d.aufgaben.push(...rein.filter((a) => !da.has(a.id)).map((a) => ({ ...a, angelegt: new Date().toISOString(), von: wer() }))); });
        dlg.close(); status(`${rein.length} Müll-Erinnerungen angelegt`); location.hash = "#aufgaben"; render();
      } catch (err) { fehler(err); }
    });
  } catch (e) { fehler(e); }
}

// Abfallkalender automatisch finden (C11): liegt im Kalender-Ordner eine Datei „Abfallkalender … .ics“
// mit noch nicht übernommenen Abfuhrtagen, bietet die App sie einmal an – übernommen wird nur per Knopf.
async function abfallImOrdner() {
  if (blattOffen() || (LS.get("abfallSpaeter", "") || "") > heute()) return;
  const ordner = CFG.datei.split("/").slice(0, -1).join("/");
  const liste = await graph(`${pfadUrl(ordner)}:/children?$select=name,file&$top=200`);
  const dateien = (liste?.value || []).filter((x) => x.file && /^abfallkalender.*\.ics$/i.test(x.name)).sort((a, b) => b.name.localeCompare(a.name));
  for (const f of dateien) {
    const meta = await graph(`${pfadUrl(`${ordner}/${f.name}`)}?select=id,@microsoft.graph.downloadUrl`);
    if (!meta) continue;
    const res = await window.RB_LADEN.datei(meta);
    if (!res.ok) continue;
    const text = await res.text(), h = heute(), ids = new Set(S.daten.aufgaben.map((a) => a.id));
    if (abfallAusIcs(text).some((a) => a.faellig >= h && !ids.has(a.id))) { await abfallImportieren(null, { text, quelle: f.name, stumm: true }); return; }
  }
}

/* ---------- Bedienung ---------- */
/* ---------- Vorschläge (Post → Aufgabe, Claude) ---------- */
const kurzDatum = (iso) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.` : "");
function vorschlagKarten() {
  return ergaenzungKarten() + (S.vorschlaege || []).filter((v) => !v.ergaenzen).map((v) => `<div class="karte vorschlag">
    <div class="karte-kopf"><h2>Vorschlag${v.von ? " von " + esc(v.von) : ""}</h2><span class="neben">${v.eintraege.length}</span></div>
    ${v.titel ? `<p class="hinweis" style="margin:0 0 8px">${esc(v.titel)}</p>` : ""}
    <ul class="vorschau-liste">${v.eintraege.slice(0, 8).map((e) => `<li>${esc(e.titel || e.sprache)}${e.datum ? ` · ${kurzDatum(e.datum)}` : ""}${e.zeit ? ` ${esc(e.zeit)}` : ""}${e.person ? ` · ${esc(e.person)}` : ""}</li>`).join("")}</ul>
    <div class="knopf-reihe"><button type="button" class="knopf" data-vs-weg="${esc(v.datei)}">Verwerfen</button><button type="button" class="knopf primaer" data-vs-ok="${esc(v.datei)}">Übernehmen</button></div></div>`).join("");
}
/* C204: Ergänzungen aus dem Büro. Was passt, wird ohne Rückfrage übernommen; ist die Aufgabe inzwischen erledigt, archiviert
   oder weg, bleibt die Datei liegen und die Karte fragt nach. Nichts verschwindet still. */
const ergaenzungOffen = (v) => v.eintraege.map((e) => ({ e, stand: ergaenzungStand(S.daten, e) })).filter((x) => x.stand.art === "offen");
function ergaenzungKarten() {
  return (S.vorschlaege || []).filter((v) => v.ergaenzen).map((v) => {
    const offen = ergaenzungOffen(v); if (!offen.length) return "";
    const serie = offen.every((x) => x.stand.grund === "serie");
    return `<div class="karte vorschlag"><div class="karte-kopf"><h2>Ergänzung${v.von ? " aus " + esc(v.von) : ""} prüfen</h2></div>
    ${offen.map(({ e, stand }) => `<p class="eg-karte"><b>„${esc(e.titel || "Aufgabe")}“ ${esc(stand.text)}.</b></p>
    <ul class="vorschau-liste">${e.text ? `<li>${esc(e.text)}</li>` : ""}${e.datum ? `<li>Neues Datum: ${ERGAENZEN.lesbar(e.datum)}</li>` : ""}${(e.unterlagen || []).map((b) => `<li>${b.art === "mail" ? "E-Mail" : "Datei"}: ${esc(b.name || b.titel || "")}</li>`).join("")}</ul>`).join("")}
    ${serie ? `<button type="button" class="knopf" data-eg-trotzdem="${esc(v.datei)}">Trotzdem ergänzen, Serie verschieben</button>` : ""}
    <div class="knopf-reihe"><button type="button" class="knopf" data-vs-weg="${esc(v.datei)}">Verwerfen</button><button type="button" class="knopf primaer" data-eg-neu="${esc(v.datei)}">Als neue Aufgabe</button></div></div>`;
  }).join("");
}
async function ergaenzungUebernehmen(datei, art = "") {
  const v = (S.vorschlaege || []).find((x) => x.datei === datei);
  if (!v) return;
  const n = v.eintraege.filter((e) => ergaenzungStand(S.daten, e).art === "bereit").length;
  if (n || art) {
    const erg = await speichern((d) => v.eintraege.map((e) => {
      const stand = ergaenzungAnwenden(d, e, art === "trotzdem");
      if (art !== "neu" || stand.art !== "offen") return stand.art;
      const a = { id: uid(), angelegt: new Date().toISOString(), von: v.von || wer(), titel: e.titel || "Aufgabe", faellig: e.datum || "", zeit: "", zeitEnde: "", ort: "", person: stand.alt?.person || "", bereich: stand.alt?.bereich || "",
        notiz: String(e.text || ""), rhythmus: null, erinnern: null, erledigt: null, ergaenzt: [e.kennung] };
      unterlagenDazu(a, e.unterlagen);
      d.aufgaben.push(a); return "angelegt";
    }));
    const namen = v.eintraege.filter((_, i) => erg[i] === "neu").map((e) => `„${e.titel}“`);
    if (erg.includes("angelegt")) status("Als neue Aufgabe angelegt"); else if (namen.length) status(`${namen.join(", ")} ergänzt`);
  }
  // Löschen erst, wenn alles sicher im OneDrive steht; bleibt die Datei liegen, verhindert die Kennung ein zweites Anwenden
  if (S.offline || !v.eintraege.length || v.eintraege.some((e) => ergaenzungStand(S.daten, e).art !== "schon")) return;
  await OD.loeschen(`${CFG.eingang}/${datei}`).catch((e) => console.warn("Eingang aufräumen", e));
  S.vorschlaege = (S.vorschlaege || []).filter((x) => x.datei !== datei);
}
async function vorschlagErledigen(datei, uebernehmen) {
  const v = (S.vorschlaege || []).find((x) => x.datei === datei);
  if (!v) return;
  try {
    // Kennung je Eintrag (C39): bleibt die Datei liegen oder übernehmen zwei Geräte gleichzeitig, entsteht nichts doppelt
    if (uebernehmen) await speichern((d) => {
      const schon = new Set([...d.aufgaben, ...d.termine, ...(d.archiv || []).map((x) => x.eintrag)].map((x) => x?.aus).filter(Boolean));
      for (const [i, e] of v.eintraege.entries()) {
        const aus = `${datei}#${i}`;
        if (schon.has(aus)) continue;
        const basis = { aus, id: uid(), angelegt: new Date().toISOString(), von: e.von || v.von || wer(), titel: e.titel || e.sprache, zeit: e.zeit || "", zeitEnde: e.zeitEnde || "", ort: e.ort || "", person: e.person || "", bereich: e.bereich || "", notiz: e.notiz || "", rhythmus: null, erinnern: e.zeit ? 30 : null };
        if (e.zuruf) basis.zuruf = true;
        if (e.bezug && typeof e.bezug === "object") basis.bezug = e.bezug;   // Unterlage: Datei in OneDrive oder E-Mail
        if (Array.isArray(e.anlagen) && e.anlagen.length) basis.anlagen = e.anlagen;   // C157: weitere Unterlagen
        if (e.mitHaken === false && e.datum) d.termine.push({ ...basis, datum: e.datum, ende: "" });
        else d.aufgaben.push({ ...basis, faellig: e.datum || "", erledigt: null });
      }
    });
    await OD.loeschen(`${CFG.eingang}/${datei}`).catch(() => {});
    if (uebernehmen) for (const e of v.eintraege) if (e.zuruf && !e.gemeldet && e.person && e.person !== (e.von || v.von)) melden([e.person], `Zuruf von ${e.von || v.von || wer()}: ${e.titel}`, "meldung.zuruf");
    S.vorschlaege = S.vorschlaege.filter((x) => x !== v);
    status(uebernehmen ? `${v.eintraege.length} übernommen` : "Vorschlag verworfen");
    render();
  } catch (e) { fehler(e); }
}

// Bestätigte Sprachbefehle („sofort“): ohne Rückfrage übernehmen
const normal = (s) => String(s || "").toLowerCase().replace(/[^a-zäöüß0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2);
function passendeAufgabe(titel) {
  const q = normal(titel), offen = offeneAufgaben();
  let best = null, punkte = 0;
  for (const a of offen) {
    const w = normal(a.titel), treffer = q.filter((x) => w.some((y) => y.startsWith(x) || x.startsWith(y))).length;
    const p = treffer / Math.max(q.length, 1) + (a.faellig && a.faellig <= heute() ? 0.1 : 0);
    if (treffer && p > punkte) { best = a; punkte = p; }
  }
  return punkte >= 0.5 ? best : null;
}
// Sprachbefehl (C60): „Verschiebe Zahnarzt auf Freitag 10 Uhr“ · „Lösche Termin Zahnarzt“.
// Nie still: Verschieben öffnet den Eintrag mit neuem Datum (Sichern tippt der Mensch), Löschen fragt wie der Knopf.
// typ „termin“ oder „aufgabe“ (C262): nur dort suchen; leer = beides
function eintragSuchen(titel, typ = "") {
  const q = normal(titel); if (!q.length) return null;
  const h = heute(), kand = [];
  if (typ !== "aufgabe") for (const t of S.daten.termine) {
    const naechst = vorkommen(t, h, plusTage(h, 400))[0];
    if (naechst) kand.push({ x: t, aufgabe: false, datum: naechst.start });
  }
  if (typ !== "termin") for (const a of offeneAufgaben()) kand.push({ x: a, aufgabe: true, datum: a.faellig || "9999" });
  let best = null;
  for (const k of kand) {
    const w = normal(k.x.titel), treffer = q.filter((x) => w.some((y) => y.startsWith(x) || x.startsWith(y))).length;
    const p = treffer / q.length;
    if (p >= 0.5 && (!best || p > best.p || (p === best.p && k.datum < best.datum))) best = { ...k, p };
  }
  return best;
}
function auftragAusfuehren() {
  let a = null;
  try { a = JSON.parse(sessionStorage.getItem("rb.auftrag") || "null"); } catch { a = null; }
  if (!a || a.modul !== "kalender" || !S.daten || Date.now() - (a.zeit || 0) > 10 * 60e3) return;
  sessionStorage.removeItem("rb.auftrag");
  if (a.art === "neu") {   // C95: Sprachbefehl → neuer Eintrag, vorausgefüllt; gespeichert wird erst mit „Sichern“
    const satz = String(a.sprache || "").replace(/^(?:neuer\s+|neue\s+)?(?:termin|aufgabe|to-?do|eintrag)\s*[:,]?\s*/i, "");
    const dlg = eintragBlatt(null, a.typ !== "termin") || $("#dlg");
    const schnell = $("#e-schnell", dlg);
    if (schnell) { schnell.value = satz; schnell.dispatchEvent(new Event("input")); }
    const haken = $("#e-haken", dlg);
    if (haken && a.typ) { haken.checked = a.typ !== "termin"; haken.dispatchEvent(new Event("change")); }
    status(`${a.typ === "termin" ? "Termin" : "Aufgabe"} vorbereitet – bitte prüfen und „Sichern“ tippen`);
    return;
  }
  const f = eintragSuchen(a.titel, a.typ);
  if (!f && a.typ) {
    const g = eintragSuchen(a.titel);   // nur der andere Typ passt: nennen, aber nicht anfassen
    status(`${a.typ === "aufgabe" ? "Keine Aufgabe" : "Kein Termin"} „${a.titel}“ gefunden${g ? `, aber ${g.aufgabe ? "die Aufgabe" : "der Termin"} „${g.x.titel}“` : " – bitte in der Liste suchen"}.`, true); return;
  }
  if (!f) { status(`„${a.titel}“ nicht gefunden – bitte in der Liste suchen.`, true); return; }
  if (a.art === "verschieben") {
    const dlg = eintragBlatt(f.x, f.aufgabe) || $("#dlg");
    if (a.datum) $("#e-datum", dlg).value = a.datum;
    if (a.uhrzeit) { $("#e-von", dlg).value = a.uhrzeit; $("#e-von", dlg).dispatchEvent(new Event("input", { bubbles: true })); $("#e-von", dlg).dispatchEvent(new Event("change", { bubbles: true })); }
    status(`${f.x.rhythmus ? "Wiederholung: ändert die ganze Serie. " : ""}Neues Datum eingetragen – bitte prüfen und sichern`);
  }
  if (a.art === "loeschen") {
    // Aufgabe: endgültig löschen (C258), Termin: archivieren. Beides nur nach Rückfrage
    if (f.aufgabe) { aufgabeAnsicht(f.x.id); $("#la-loeschen")?.click(); return; }
    const dlg = eintragBlatt(f.x, false) || $("#dlg");
    $("#e-loeschen", dlg)?.click();
  }
}
document.addEventListener("rb-auftrag", () => setTimeout(auftragAusfuehren, 50));
async function sofortAnwenden() {
  // Ergänzungen und Abhaken in der Reihenfolge, in der sie entstanden sind
  const liste = (S.vorschlaege || []).filter((v) => v.sofort || v.ergaenzen).sort((a, b) => String(a.geaendert || "").localeCompare(String(b.geaendert || "")));
  for (const v of liste) {
    try {
      if (v.ergaenzen) { await ergaenzungUebernehmen(v.datei); continue; }
      if (v.sammlung === "abhaken") {
        for (const [i, e] of v.eintraege.entries()) {
          const a = (e.id && offeneAufgaben().find((x) => x.id === e.id)) || passendeAufgabe(e.titel);
          if (a) await erledigen(a.id, `${v.datei}#${i}`);  // sonst betrifft es eine Liste oder Routine (Familie)
        }
        await OD.loeschen(`${CFG.eingang}/${v.datei}`).catch(() => {});
        S.vorschlaege = S.vorschlaege.filter((x) => x !== v);
        continue;
      }
      v.eintraege = v.eintraege.map((e) => {
        if (!e.sprache) return e;
        const s = schnellLesen(e.sprache);
        if (e.zuruf) { const tt = String(s.titel || e.sprache).trim(); return { titel: tt.charAt(0).toUpperCase() + tt.slice(1), datum: s.datum, zeit: s.zeit, zeitEnde: s.zeitEnde, person: e.person, von: e.von, zuruf: true, gemeldet: !!e.gemeldet, mitHaken: true }; }
        return { titel: s.titel || e.sprache, datum: s.datum, zeit: s.zeit, zeitEnde: s.zeitEnde, person: s.person, mitHaken: !istGeburtstag({ titel: s.titel }) || !s.datum };
      });
      await vorschlagErledigen(v.datei, true);
    } catch (e) { fehler(e); }
  }
  if (liste.length) render();
}

function binde(main) {
  $$("[data-vs-ok]", main).forEach((b) => b.addEventListener("click", () => vorschlagErledigen(b.dataset.vsOk, true)));
  $$("[data-vs-weg]", main).forEach((b) => b.addEventListener("click", () => vorschlagErledigen(b.dataset.vsWeg, false)));
  for (const [art, wahl] of [["neu", "[data-eg-neu]"], ["trotzdem", "[data-eg-trotzdem]"]]) $$(wahl, main).forEach((b) => b.addEventListener("click", async () => {
    b.disabled = true;
    try { await ergaenzungUebernehmen(art === "neu" ? b.dataset.egNeu : b.dataset.egTrotzdem, art); render(); } catch (e) { fehler(e); b.disabled = false; }
  }));
  $("#f-bereich", main)?.addEventListener("change", (e) => { A.bereich = e.target.value; render(); });
  $$("[data-wen]", main).forEach((b) => b.addEventListener("click", () => { A.wen = b.dataset.wen; LS.set("wen", A.wen); render(); }));
  $("#zuruf-neu", main)?.addEventListener("click", zurufOeffnen);
  $("#f-suche", main)?.addEventListener("input", (e) => { A.suche = e.target.value; clearTimeout(binde.t); binde.t = setTimeout(() => { render(); const s = $("#f-suche"); if (document.activeElement === s) return; s.focus(); s.setSelectionRange(s.value.length, s.value.length); }, 250); });
  $("#k-zurueck", main)?.addEventListener("click", () => { A.monat = plusMonate(A.monat + "-01", -1).slice(0, 7); render(); });
  $("#k-vor", main)?.addEventListener("click", () => { A.monat = plusMonate(A.monat + "-01", 1).slice(0, 7); render(); });
  wischen($("#k-gitter", main), (r) => { A.monat = plusMonate(A.monat + "-01", r).slice(0, 7); render(); });
  $$(".k-ansicht button", main).forEach((b) => b.addEventListener("click", () => { A.ansicht = b.dataset.ansicht; LS.set("ansicht", A.ansicht); render(); }));
  $("#w-zurueck", main)?.addEventListener("click", () => { A.tag = plusTage(A.tag, -7); A.monat = A.tag.slice(0, 7); render(); });
  $("#w-vor", main)?.addEventListener("click", () => { A.tag = plusTage(A.tag, 7); A.monat = A.tag.slice(0, 7); render(); });
  $("#k-heute", main)?.addEventListener("click", () => { A.tag = heute(); A.monat = A.tag.slice(0, 7); render(); });
  $$("[data-tag]", main).forEach((b) => b.addEventListener("click", () => { A.tag = b.dataset.tag; if (A.tag.slice(0, 7) !== A.monat) A.monat = A.tag.slice(0, 7); render(); }));
  $$("[data-termin]", main).forEach((b) => b.addEventListener("click", () => terminBlatt(S.daten.termine.find((t) => t.id === b.dataset.termin), b.dataset.start)));
  $$("[data-aufgabe]", main).forEach((b) => b.addEventListener("click", () => aufgabeAnsicht(b.dataset.aufgabe)));
  $$("[data-archiv]", main).forEach((b) => b.addEventListener("click", () => archivDetail(b.dataset.archiv)));
  $("#a-archiv", main)?.addEventListener("click", archivBlatt);
  $("#m-archiv", main)?.addEventListener("click", archivBlatt);
  $("#m-ablage", main)?.addEventListener("click", () => ABLAGE.einstellBlatt());
  $$("[data-erledigt]", main).forEach((b) => b.addEventListener("click", async () => {
    b.classList.add("an"); b.disabled = true;
    try { await erledigen(b.dataset.erledigt); render(); } catch (e) { fehler(e); b.classList.remove("an"); b.disabled = false; }
  }));
  wischenBinden(main);
  $("#m-export", main)?.addEventListener("click", (e) => jetztExportieren(e.currentTarget));
  $("#m-kalender", main)?.addEventListener("click", kalenderWahl);
  $("#m-import", main)?.addEventListener("click", () => $("#m-datei", main).click());
  $("#m-datei", main)?.addEventListener("change", (e) => { if (e.target.files[0]) importieren(e.target.files[0]); e.target.value = ""; });
  $("#m-abfall", main)?.addEventListener("click", () => $("#m-abfall-datei", main).click());
  $("#m-excel", main)?.addEventListener("click", async () => {
    try { if (!S.excel) { status("Excel wird gelesen …"); await excelPruefen(); } S.excel ? excelBlatt() : status("Keine Änderungen in der Excel"); } catch (e) { fehler(e); }
  });
  $("#m-ics", main)?.addEventListener("click", () => $("#m-ics-datei", main).click());
  $("#m-ics-datei", main)?.addEventListener("change", (e) => { const l = [...e.target.files]; e.target.value = ""; if (l.length) kalenderUebernehmen(l); });
  $("#m-ics-zurueck", main)?.addEventListener("click", importZuruecknehmen);
  $("#m-kinder", main)?.addEventListener("click", kinderBlatt);
  $("#m-bereiche", main)?.addEventListener("click", bereicheBlatt);
  $$("#m-geb button", main).forEach((b) => b.addEventListener("click", async () => {
    const w = +b.dataset.w, alt = gebErinnern(S.daten), neu = alt.includes(w) ? alt.filter((x) => x !== w) : alt.concat(w);
    try { await speichern((d) => { d.geburtstagErinnern = neu.sort((x, y) => y - x); }); status("Geburtstage: " + gebErinnernText(S.daten)); exportBald(); render(); }
    catch (e) { fehler(e); }
  }));
  $("#jd-abfall-import", main)?.addEventListener("click", () => $("#m-abfall-datei", main).click());
  $("#jd-ferien-laden", main)?.addEventListener("click", async () => { status("Schulferien werden geladen …"); const ok = await ferienLaden(true); status(ok ? "Schulferien aktualisiert" : "Laden nicht möglich – bitte später erneut oder Quelle öffnen", !ok); });
  $("#m-abfall-datei", main)?.addEventListener("change", (e) => { if (e.target.files[0]) abfallImportieren(e.target.files[0]); e.target.value = ""; });
  $("#m-laden", main)?.addEventListener("click", () => neuLaden());
  $("#m-ab", main)?.addEventListener("click", () => AUTH.abmelden());
  $$("#m-ich button", main).forEach((b) => b.addEventListener("click", () => { LS.set("ich", b.dataset.w); render(); }));
  $$("#m-design button", main).forEach((b) => b.addEventListener("click", () => { LS.set("design", b.dataset.w); window.RB_THEMA?.setzen(b.dataset.w); design(); render(); }));
}
$(".plus").addEventListener("click", () => eintragBlatt(null, true));

/* ---------- Meldungen ---------- */
function status(t, istFehler = false, aktion = null) {
  const el = $("#meldung");
  el.innerHTML = esc(t) + (aktion ? `<button type="button" class="meldung-aktion">${esc(aktion.label)}</button>` : "");
  el.classList.toggle("fehler", istFehler); el.classList.toggle("mit-aktion", !!aktion); el.classList.add("an");
  if (aktion) el.querySelector(".meldung-aktion").addEventListener("click", () => { el.classList.remove("an"); aktion.fn(); });
  clearTimeout(status.t);
  if (window.RB_MELDUNG) RB_MELDUNG.unten(el, t, istFehler, !!aktion); else status.t = setTimeout(() => el.classList.remove("an"), istFehler || aktion ? 6000 : 2800);
}
function fehler(e) {
  console.error(e);
  if (e instanceof NichtAngemeldet) { zeigeLogin("Die Anmeldung ist abgelaufen. Bitte erneut anmelden."); return; }
  status(e.message || String(e), true);
}

/* ---------- Excel → App (C109): Änderungen prüfen und übernehmen ---------- */
function excelGefunden() {
  if (!S.excel) return;
  status(`In Excel geändert: ${S.excel.liste.length} Einträge`, false, { label: "Prüfen", fn: excelBlatt });
}
function excelBlatt() {
  const liste = S.excel?.liste || [];
  const zeile = (c, i) => {
    const art = c.art === "aufgabe" ? "Aufgabe" : "Termin";
    const was = c.typ === "neu" ? "neu" : c.typ === "fehlt" ? "in Excel gelöscht → wird archiviert" : c.felder.map((f) => `${FELD_NAME[f.f] || f.f}: ${f.alt || "–"} → ${f.neu || "–"}`).join(" · ");
    return `<label class="eintrag xl-zeile"><input type="checkbox" data-xl="${i}" ${c.an ? "checked" : ""}><span class="e-text">${esc(c.titel || "(ohne Titel)")}<span class="e-sub">${art} · ${esc(was)}</span></span></label>`;
  };
  const dlg = blattOeffnen(blattHtml("Änderungen aus Excel", `
    <p class="hinweis">Jemand hat in „Aufgaben aktuell.xlsx“ gearbeitet. Angehakte Änderungen werden übernommen. In Excel gelöschte Zeilen sind bewusst nicht angehakt; angehakt werden sie archiviert, nicht gelöscht.</p>
    <div class="gruppe">${liste.map(zeile).join("")}</div>
    <button type="button" class="knopf" id="xl-verwerfen" style="margin-top:12px">Excel-Änderungen verwerfen (Excel wird neu geschrieben)</button>`,
    `<button type="button" class="knopf" data-zu>Später</button><button type="submit" class="knopf primaer">Übernehmen</button>`, "xl-form"));
  $$("[data-xl]", dlg).forEach((b) => b.addEventListener("change", () => { liste[+b.dataset.xl].an = b.checked; }));
  $("#xl-verwerfen", dlg).addEventListener("click", async () => {
    if (!confirm("Die Änderungen in der Excel gehen verloren. Wirklich verwerfen?")) return;
    try { await exportSchreiben(false, true); dlg.close(); status("Excel neu aus der App geschrieben"); render(); } catch (e) { fehler(e); }
  });
  $("#xl-form", dlg).addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!liste.some((c) => c.an)) { status("Bitte mindestens eine Änderung anhaken.", true); return; }
    const n = liste.filter((c) => c.an).length, loeschen = liste.filter((c) => c.an && c.typ === "fehlt").length;
    try {
      const tun = () => speichern((d) => excelAnwenden(d, liste));
      await (loeschen && window.DATENWAECHTER ? DATENWAECHTER.erlauben(tun) : tun());
      await exportSchreiben(false, true);
      dlg.close(); status(`${n} Änderung${n === 1 ? "" : "en"} aus Excel übernommen`); render();
    } catch (err) { fehler(err); }
  });
}

/* ---------- Darstellung ---------- */
function design() {
  const d = LS.get("design", "dunkel"), root = document.documentElement;
  if (d === "dunkel") root.setAttribute("data-theme", "dark");
  else if (d === "hell") root.setAttribute("data-theme", "light");
  else if (window.RB_THEMA) RB_THEMA.anwenden(); else root.removeAttribute("data-theme");
  const dunkel = d === "dunkel" || (d === "automatisch" && matchMedia("(prefers-color-scheme: dark)").matches);
  $('meta[name="theme-color"]').setAttribute("content", dunkel ? "#151515" : "#ffffff");
}
design();

/* ---------- Start ---------- */
function zeigeLogin(text) {
  $("#stand").textContent = ""; $(".nav").hidden = true; $(".plus").hidden = true; $("#werkzeug").hidden = true; masse();
  $("#inhalt").innerHTML = `<div class="login">
    <img src="icons/icon-192.png" alt="" width="72" height="72" style="border-radius:18px;margin:0 auto 18px;display:block">
    <h2>Anmelden</h2>
    <p>${esc(text || "Mit dem Microsoft-Konto anmelden. Termine und Aufgaben liegen in eurem OneDrive.")}</p>
    <button class="knopf primaer" id="btn-login">Mit Microsoft anmelden</button></div>`;
  $("#btn-login").addEventListener("click", () => AUTH.anmelden());
}
async function neuLaden() {
  try { await laden(); render(); KONTO.bald(); await sofortAnwenden(); ABLAGE.bald(); }
  catch (e) { if (e instanceof NichtAngemeldet) zeigeLogin(); else fehler(e); }
}
// Direkter Weg zu einer Aufgabe (#aufgabe=<id>, von „Heute“, Suche und Mitteilungen): Liste und darüber die Leseansicht.
// Aus dem Gerätespeicher heraus nur, wenn sie dort schon steht; gemeldet wird eine fehlende erst nach dem Laden.
function aufgabeAusAdresse(geladen = true) {
  const m = location.hash.match(/^#aufgabe=(.+)$/);
  if (!m || !S.daten || blattOffen()) return;
  let id = m[1];
  try { id = decodeURIComponent(id); } catch { /* unverändert suchen */ }
  if (!geladen && !S.daten.aufgaben.some((a) => a.id === id)) return;
  history.replaceState(null, "", "#aufgaben");
  aufgabeAnsicht(id);
}
/* Unsichtbar übernehmen (C39): Die Startseite und die anderen Module laden den Kalender kurz in einem Rahmen namens „rb-still“
   (sprachbefehl.js, uebernehmen). Er übernimmt nur bestätigte Befehle aus dem Eingang, mit derselben Speicherlogik wie sonst,
   und meldet sich zurück. Kann er nicht (keine Anmeldung, kein Netz, offene Offline-Eingaben), bleibt die Datei für das nächste
   Öffnen des Kalenders liegen. Keine Fragen, keine Blätter: hier sieht sie niemand. */
const STILL = window.name === "rb-still" && parent !== window;
async function stillUebernehmen() {
  const sagen = (was, n = 0) => parent.postMessage({ rb: "kalender-still", was, n }, location.origin);
  try {
    if (!LS.get("token", null) || !wer() || OFFLINE.offen()) return;
    await laden();
    if (S.offline || S.nurLesen) return;
    const n = (S.vorschlaege || []).filter((v) => v.sofort || v.ergaenzen).length;
    if (!n) return;
    await sofortAnwenden();
    sagen("uebernommen", n);
    await letzteMeldung;
    clearTimeout(exportTimer); clearTimeout(planTimer);
    await exportSchreiben(false); LS.set("exportAktuell", new Date().toISOString());
  } catch (e) { console.warn("Still übernehmen", e); }
  finally { sagen("fertig"); }
}
async function start() {
  $("#stand").textContent = "Laden …";
  try {
    await AUTH.rueckkehr();
    if (!LS.get("token", null)) { zeigeLogin(); return; }
    OFFLINE.beobachten();
    const abdruck = () => JSON.stringify([S.daten, S.vorschlaege || [], S.wv || [], !!S.offline]);
    const sofort = location.hash !== "#sprechen" && ausSpeicher(), vorher = sofort && abdruck();
    if (sofort) { render(); aufgabeAusAdresse(false); $("#stand").textContent = "Aktualisiere …"; }
    await ladenStarten();
    if (sofort && abdruck() === vorher) standAktuell();   // nichts Neues: Ansicht und Scrollstand bleiben
    else if (location.hash === "#sprechen") { history.replaceState(null, "", "#kalender"); render(); blattAutoSprechen = true; eintragBlatt(null, true); }
    else render();
    if (!wer()) ichWaehlen();
    else aufgabeAusAdresse();
    sofortAnwenden().finally(() => ABLAGE.bald(3000));
    auftragAusfuehren();
    ferienLaden();
    KONTO.bald();
    setTimeout(() => abfallImOrdner().catch((e) => console.warn("Abfallkalender", e)), 1500);
    setTimeout(() => excelPruefen().then((x) => x && excelGefunden()).catch((e) => console.warn("Excel-Abgleich", e)), 2500);
    // Monatliche Sicherung beim ersten Öffnen im Monat (still im Hintergrund)
    monatsExportFaellig().then((ja) => {
      if (ja) status("Monatliche Sicherung im OneDrive abgelegt");
      else if (LS.get("cockpitTag") !== heute()) return cockpitSchreiben().then(() => LS.set("cockpitTag", heute()));
    }).catch((e) => console.warn("Monatsexport", e));
  } catch (e) {
    if (e instanceof NichtAngemeldet) zeigeLogin();
    else if (S.daten) { standAktuell(); fehler(e); }
    else zeigeLogin("Fehler: " + (e.message || e));
  }
}
addEventListener("hashchange", () => { render(); scrollTo(0, 0); aufgabeAusAdresse(); });
document.addEventListener("visibilitychange", () => {
  if (!STILL && !document.hidden && S.daten && !blattOffen() && Date.now() - S.geladenUm > 60 * 1000) neuLaden();
});
if (!location.hash) history.replaceState(null, "", "#kalender");
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
// Zuruf oder Haken im Kalender selbst gesprochen: gleich übernehmen, nicht erst beim nächsten Laden (C39)
document.addEventListener("rb-sprachbefehl", (e) => { if (["zuruf", "abhaken"].includes(e.detail?.art) && S.daten) neuLaden(); });
if (STILL) stillUebernehmen(); else start();
