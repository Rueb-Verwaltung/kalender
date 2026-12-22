/* Kalender – Ordner im OneDrive wählen (C157). Der Baum ist derselbe wie im Büro (scan-eingang/ordnerbaum.js, C146);
   Änderungen bitte in beiden Dateien. Antippen wählt und klappt auf, der Pfeil klappt nur. */
"use strict";
const pfadSauber = (p) => String(p || "").trim().replace(/^\/+|\/+$/g, "");
const ordnerKlein = (p) => pfadSauber(p).toLowerCase();
OD.unterordner = async (pfad) => {
  const p = pfadSauber(op(pfad || ""));
  let url = (p ? `${pfadUrl(p)}:/children` : `${GRAPH}/root/children`) + "?$select=id,name,folder&$top=200", alle = [];
  while (url) {
    const j = await graph(url);
    if (!j) return null;
    alle = alle.concat(j.value.filter((i) => i.folder));
    url = j["@odata.nextLink"] || null;
  }
  return alle.filter((i) => !/^0 Sicherung/i.test(i.name)).map((i) => ({ name: i.name, leer: i.folder.childCount === 0 })).sort((a, b) => a.name.localeCompare(b.name, "de", { numeric: true }));
};

const BAUM = (() => {
  const FRISCH = 60e3, speicher = new Map(), offeneBaeume = new Set();
  function kinder(pfad) {
    const k = ordnerKlein(pfad), alt = speicher.get(k);
    if (alt && Date.now() - alt.zeit < FRISCH) return alt.liste;
    const liste = OD.unterordner(pfad).catch((e) => { speicher.delete(k); throw e; });
    speicher.set(k, { zeit: Date.now(), liste });
    return liste;
  }
  // Baum unter ein Ordnerfeld hängen; offen = sofort zeigen, sonst hinter einem Knopf (z. B. zweiter Ordner)
  function anhaengen(inp, nach, offen = true) {
    const box = document.createElement("div"); box.className = "ordner-wahl";
    box.innerHTML = `${offen ? "" : `<button type="button" class="knopf-klein ob-auf" aria-expanded="false">Ordner auswählen ›</button>`}
      <div class="ob"${offen ? "" : " hidden"}><p class="ob-info" role="status" hidden></p><div class="ob-baum" role="group" aria-label="Ordner im OneDrive"><p class="leise">Ordner werden gelesen …</p></div></div>`;
    nach.after(box);
    const feld = $(".ob", box), baum = $(".ob-baum", box), info = $(".ob-info", box), auf = $(".ob-auf", box);
    const aufgeklappt = new Set();
    let gewaehlt = null, lauf = 0, gestartet = false;
    const sagen = (t) => { info.textContent = t || ""; info.hidden = !t; };
    async function ebene(pfad, tiefe) {
      const liste = await kinder(pfad);
      if (!liste) { aufgeklappt.delete(ordnerKlein(pfad)); return tiefe ? "" : `<p class="leise">Keine Ordner gefunden.</p>`; }
      if (!liste.length) return tiefe ? `<p class="leise ob-leer" style="--e:${tiefe}">Keine Unterordner</p>` : `<p class="leise">Keine Ordner gefunden.</p>`;
      const teile = await Promise.all(liste.map(async (o) => {
        const p = pfad ? `${pfad}/${o.name}` : o.name, k = ordnerKlein(p), ist = aufgeklappt.has(k) && !o.leer;
        const innen = ist ? await ebene(p, tiefe + 1) : "";
        return `<li><div class="ob-zeile${k === gewaehlt ? " gewaehlt" : ""}" style="--e:${tiefe}">${o.leer ? `<span class="ob-pfeil"></span>` : `<button type="button" class="ob-pfeil" data-ob-klapp="${esc(p)}" aria-expanded="${ist}" aria-label="${esc(o.name)} ${ist ? "zuklappen" : "aufklappen"}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button>`}
          <button type="button" class="ob-name" data-ob="${esc(p)}"${k === gewaehlt ? ' aria-current="true"' : ""}>${ic("ordner")}<span>${esc(o.name)}</span></button></div>${innen}</li>`;
      }));
      return `<ul>${teile.join("")}</ul>`;
    }
    async function zeichnen(hin = false) {
      const nr = ++lauf; let html;
      try { html = await ebene("", 0); } catch (e) { if (nr === lauf) baum.innerHTML = `<p class="leise">Ordner konnten nicht gelesen werden. <button type="button" class="knopf-klein" data-ob-neu>Nochmal</button></p>`; return; }
      if (nr !== lauf) return;
      const a = document.activeElement, fokus = baum.contains(a) ? (a.dataset.ob !== undefined ? `[data-ob="${CSS.escape(a.dataset.ob)}"]` : a.dataset.obKlapp !== undefined ? `[data-ob-klapp="${CSS.escape(a.dataset.obKlapp)}"]` : "") : "";
      const oben = baum.scrollTop;
      baum.innerHTML = html; baum.scrollTop = oben;
      if (fokus) $(fokus, baum)?.focus({ preventScroll: true });
      if (hin) { const z = $(".gewaehlt", baum); if (z) baum.scrollTop += z.getBoundingClientRect().top - baum.getBoundingClientRect().top - 52; }   // nur im Baum rollen, nicht das Blatt
    }
    // Zum Ordner im Feld aufklappen; fehlt er, bis zur letzten vorhandenen Ebene
    async function folgen() {
      if (feld.hidden) return;
      const ziel = pfadSauber(op(pfadSauber(inp.value)));
      if (gestartet && ordnerKlein(ziel) === (gewaehlt ?? "")) return;
      gestartet = true; gewaehlt = ordnerKlein(ziel); sagen("");
      const teile = ziel.split("/").filter(Boolean);
      try {
        const ebenen = await Promise.all(teile.map((_, i) => kinder(teile.slice(0, i).join("/"))));
        if (gewaehlt !== ordnerKlein(ziel)) return;
        for (let i = 0; i < teile.length; i++) {
          if (!ebenen[i]?.some((o) => o.name.toLowerCase() === teile[i].toLowerCase())) { sagen(`„${teile[i]}“ gibt es ${i ? `in „${teile[i - 1]}“` : "im OneDrive"} nicht.`); break; }
          if (i < teile.length - 1) aufgeklappt.add(ordnerKlein(teile.slice(0, i + 1).join("/")));
        }
      } catch { /* zeichnen meldet die Störung */ }
      zeichnen(true);
    }
    const klappen = async (p) => {
      const k = ordnerKlein(p);
      if (aufgeklappt.has(k)) { aufgeklappt.delete(k); return zeichnen(); }
      aufgeklappt.add(k);
      // Ordner inzwischen weg (verschoben, umbenannt, gelöscht): Struktur frisch lesen
      const l = await kinder(p).catch(() => undefined);
      if (l === null) { speicher.clear(); aufgeklappt.delete(k); sagen("Die Ordner im OneDrive haben sich geändert. Hier ist der neue Stand."); }
      return zeichnen();
    };
    baum.addEventListener("click", (e) => {
      const kn = e.target.closest("button"); if (!kn) return;
      if (kn.dataset.obNeu !== undefined) { speicher.clear(); return zeichnen(true); }
      if (kn.dataset.obKlapp !== undefined) return klappen(kn.dataset.obKlapp);
      if (inp.readOnly) return;
      const p = kn.dataset.ob, k = ordnerKlein(p), schon = k === gewaehlt;
      gewaehlt = k; sagen("");
      if (!schon) { inp.value = p; inp.dispatchEvent(new Event("input", { bubbles: true })); }
      if (schon || !aufgeklappt.has(k)) klappen(p); else zeichnen();
    });
    let uhr; inp.addEventListener("input", () => { clearTimeout(uhr); uhr = setTimeout(folgen, 500); });
    auf?.addEventListener("click", () => { feld.hidden = !feld.hidden; auf.setAttribute("aria-expanded", String(!feld.hidden)); auf.textContent = feld.hidden ? "Ordner auswählen ›" : "Ordner ausblenden"; folgen(); });
    inp._baum = { folgen, auffrischen: () => { if (!feld.hidden) zeichnen(); }, box };
    offeneBaeume.add(inp);
    folgen();
    return inp._baum;
  }
  // Zurück in der App: vielleicht wurde im OneDrive etwas verschoben
  function auffrischen() {
    speicher.clear();
    for (const inp of offeneBaeume) inp.isConnected ? inp._baum.auffrischen() : offeneBaeume.delete(inp);
  }
  return { anhaengen, auffrischen };
})();
