/* Eigene Uhrzeit-Auswahl (C175) statt der Uhr des Geräts: Blatt von unten mit Schnellwahl, Stunden, Minuten in 5er-Schritten;
   genaue Zeiten lassen sich eintippen. Das native Feld <input type="time"> bleibt als Speicher des Werts (HH:MM) erhalten,
   damit Sprachbefehl, Kurzeingabe und Prüfungen unverändert arbeiten. */
const UHRZEIT = (() => {
  const zz = (n) => String(n).padStart(2, "0");
  const ausMin = (m) => `${zz(Math.floor(m / 60))}:${zz(m % 60)}`;
  const inMin = (z) => +z.slice(0, 2) * 60 + +z.slice(3, 5);
  // „9“, „903“, „9:3“, „9.30“, „09:03 Uhr“ → HH:MM, sonst ""
  function lesen(text) {
    const t = String(text).replace(/uhr/i, "").trim();
    const m = /^(\d{1,2})\s*[:.,h ]\s*(\d{1,2})$/.exec(t) || /^(\d{1,2})$/.exec(t) || /^(\d{1,2})(\d{2})$/.exec(t);
    if (!m) return "";
    const h = +m[1], min = +(m[2] || 0);
    return h < 24 && min < 60 ? `${zz(h)}:${zz(min)}` : "";
  }
  // Schnellwahl: heute „in …“ (auf 5 Minuten aufgerundet, nicht über Mitternacht), sonst übliche Uhrzeiten; „Bis“ ab Beginn
  function vorschlaege({ von, datum, jetzt = new Date() }) {
    const ab = (basis, liste, rund) => liste.map(([n, t]) => [t, rund ? Math.ceil((basis + n) / 5) * 5 : basis + n]).filter(([, m]) => m < 1440).map(([t, m]) => [t, ausMin(m)]);
    if (von) return [...ab(inMin(von), [[30, "+ 30 Min."], [60, "+ 1 Std."], [120, "+ 2 Std."]]), ["Ohne Ende", ""]];
    const h = !datum || datum === heute() ? ab(jetzt.getHours() * 60 + jetzt.getMinutes(), [[15, "in 15 Min."], [30, "in 30 Min."], [60, "in 1 Std."]], true)
      : ["08:00", "12:00", "18:00"].map((z) => [z, z]);
    return [...h, ["Ganztägig", ""]];
  }
  function start({ von, datum, jetzt = new Date() }) {
    if (von) return ausMin(Math.min(inMin(von) + 60, 1435));
    return !datum || datum === heute() ? `${zz(Math.min(jetzt.getHours() + 1, 23))}:00` : "09:00";
  }
  function oeffnen(inp, { titel, von = "", datum = "" }) {
    let wert = inp.value ? inp.value.slice(0, 5) : start({ von, datum });
    const raster = (art, werte) => `<div class="uz-raster" role="group" aria-label="${art === "h" ? "Stunde" : "Minute"}">${werte.map((n) => `<button type="button" data-${art}="${zz(n)}">${art === "h" ? n : zz(n)}</button>`).join("")}</div>`;
    const dlg = blattOeffnen(blattHtml(titel, `
      <div class="uz-schnell">${vorschlaege({ von, datum }).map(([t, z]) => `<button type="button" data-z="${z}">${t}</button>`).join("")}</div>
      <input id="uz-text" class="uz-text" inputmode="numeric" autocomplete="off" maxlength="9" aria-label="Uhrzeit eintippen" aria-describedby="uz-fehler">
      <p class="uz-fehler" id="uz-fehler" role="alert"></p>
      <span class="uz-lbl">Stunde</span>${raster("h", [...Array(24).keys()])}
      <span class="uz-lbl">Minute</span>${raster("m", [...Array(12).keys()].map((n) => n * 5))}`,
      `<button type="button" class="knopf" data-zu>Abbrechen</button><button type="submit" class="knopf primaer" autofocus>Übernehmen</button>`, "uzform"), { dlg: $("#dlg2"), klein: true });
    const text = $("#uz-text", dlg), fehlerFeld = $("#uz-fehler", dlg);
    const zeigen = (auchText = true) => {
      if (auchText) text.value = wert;
      fehlerFeld.textContent = "";
      $$("[data-h]", dlg).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.h === wert.slice(0, 2))));
      $$("[data-m]", dlg).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.m === wert.slice(3))));
    };
    const setzen = (z) => {
      inp.value = z; dlg.close();
      for (const art of ["input", "change"]) inp.dispatchEvent(new Event(art, { bubbles: true }));
    };
    $$("[data-h]", dlg).forEach((b) => b.addEventListener("click", () => { wert = b.dataset.h + wert.slice(2); zeigen(); }));
    $$("[data-m]", dlg).forEach((b) => b.addEventListener("click", () => { wert = wert.slice(0, 3) + b.dataset.m; zeigen(); }));
    $$("[data-z]", dlg).forEach((b) => b.addEventListener("click", () => setzen(b.dataset.z)));
    text.addEventListener("focus", () => text.select());
    text.addEventListener("input", () => { const z = lesen(text.value); if (z) { wert = z; zeigen(false); } });
    $("#uzform", dlg).addEventListener("submit", (e) => {
      e.preventDefault();
      const z = lesen(text.value);
      if (!z) { fehlerFeld.textContent = "Bitte so eintippen: 9:30"; text.focus(); return; }
      setzen(z);
    });
    zeigen();
  }
  // Ganze Zeile als Knopf über das Feld legen; das native Feld bekommt keine Berührung und öffnet deshalb nie die Geräte-Uhr
  function anhaengen(inp, angaben) {
    const zeile = inp.closest(".feld"); if (!zeile || zeile.classList.contains("zeit-feld")) return;
    zeile.classList.add("zeit-feld"); inp.tabIndex = -1;
    const k = document.createElement("button");
    k.type = "button"; k.className = "uz-knopf"; k.setAttribute("aria-haspopup", "dialog"); k.dataset.fuer = inp.id;
    const name = () => k.setAttribute("aria-label", `${angaben().titel}: ${inp.value ? inp.value.slice(0, 5) + " Uhr" : inp.dataset.leer || "leer"}, ändern`);
    k.addEventListener("focus", name); k.addEventListener("click", () => oeffnen(inp, angaben()));
    inp.addEventListener("input", name); name(); zeile.append(k);
  }
  return { anhaengen, lesen, vorschlaege, start };
})();
