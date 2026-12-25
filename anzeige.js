/* Kalender – Unterlagen im Vollbild in der App (C207): E-Mail mit Anlagen, PDF, Text, Office (als PDF von OneDrive).
     ANZEIGE.oeffnen({ id, name })   Datei aus dem OneDrive; Fotos, Videos und Ton zeigt weiter RB_MEDIEN
   Nur lesen: Es wird nichts gespeichert, heruntergeladen oder geändert. Ausweg ist immer „In OneDrive öffnen“.
   PDF: pdf.js von Mozilla (lib/pdfjs, Apache-2.0), wird erst beim ersten PDF geladen. */
"use strict";
const ANZEIGE = (() => {
  const PDFJS = "4.10.38", GRENZE = 60e6;
  const endung = (n) => (/\.([a-z0-9]{1,5})$/i.exec(n || "") || [])[1]?.toLowerCase() || "";
  const OFFICE = /^(docx?|docm|dotx?|xlsx?|xlsm|xlsb|pptx?|pptm|ppsx?|odt|ods|odp|rtf)$/;
  function artVon(name, typ = "") {
    const e = endung(name);
    if (window.RB_MEDIEN?.istMedium({ name: name || "", typ })) return "medium";
    if (e === "pdf" || typ === "application/pdf") return "pdf";
    if (e === "eml" || typ === "message/rfc822") return "mail";
    if (/^html?$/.test(e) || typ === "text/html") return "html";
    if (/^(txt|csv|log|md|ics|vcf|json|xml)$/.test(e) || /^text\//.test(typ)) return "text";
    return OFFICE.test(e) ? "office" : "";
  }
  async function laden(url) {
    let r; try { r = await fetch(url, { cache: "no-store" }); } catch { throw new Error("Keine Verbindung zum OneDrive."); }
    if (!r.ok) throw new Error(`OneDrive-Fehler (${r.status}).`);
    return new Uint8Array(await r.arrayBuffer());
  }
  // Office-Dateien wandelt OneDrive beim Abruf in PDF um; die Datei selbst bleibt unverändert
  async function alsPdf(id) {
    const tok = await AUTH.token(); if (!tok) throw new NichtAngemeldet();
    let r; try { r = await fetch(`${GRAPH}/items/${encodeURIComponent(id)}/content?format=pdf`, { headers: { Authorization: "Bearer " + tok }, cache: "no-store" }); } catch { throw new Error("OneDrive konnte die Datei nicht umwandeln."); }
    if (!r.ok) throw new Error("OneDrive konnte die Datei nicht umwandeln.");
    return new Uint8Array(await r.arrayBuffer());
  }

  /* ---------- Vollbild ---------- */
  // Jede Anzeige ist ein eigener Dialog: „Zurück“ (Knopf und Geste, gemeinsam.js) führt von der Anlage zur Mail
  function fenster(name, id) {
    const el = document.createElement("dialog"); el.className = "anz"; el.setAttribute("aria-label", name || "Unterlage");
    el.innerHTML = `<header class="anz-leiste"><button type="button" class="anz-zu" aria-label="Zurück">←</button><span class="anz-name">${esc(name || "Unterlage")}</span>
      <span class="anz-zoom" hidden><button type="button" data-z="-1" aria-label="Verkleinern">−</button><button type="button" data-z="1" aria-label="Vergrößern">+</button></span>
      ${id ? `<button type="button" class="anz-od" aria-label="In OneDrive öffnen">OneDrive</button>` : ""}</header>
      <div class="anz-inhalt" tabindex="-1" autofocus><p class="anz-info" role="status">Wird geladen …</p></div>`;
    document.body.appendChild(el);
    const f = { el, id, inhalt: el.querySelector(".anz-inhalt"), offen: true, zu: [] };
    el.querySelector(".anz-zu").addEventListener("click", () => el.close());
    el.querySelector(".anz-od")?.addEventListener("click", () => onedriveOeffnen(() => webAdresse(id)));
    el.addEventListener("close", () => { f.offen = false; f.zu.forEach((fn) => { try { fn(); } catch {} }); el.remove(); });
    el.showModal();
    return f;
  }
  function hinweis(f, text) {
    if (!f.offen) return;
    f.el.querySelector(".anz-zoom").hidden = true;
    f.inhalt.className = "anz-inhalt";
    f.inhalt.innerHTML = `<div class="anz-info" role="alert"><p>${esc(text)}</p>${f.id ? `<button type="button" class="knopf primaer" data-ausweg>In OneDrive öffnen</button>` : ""}</div>`;
    f.inhalt.querySelector("[data-ausweg]")?.addEventListener("click", () => onedriveOeffnen(() => webAdresse(f.id)));
  }
  async function versuchen(f, fn) {
    try { await fn(); } catch (e) {
      console.warn("Anzeige", e);
      hinweis(f, e instanceof NichtAngemeldet ? "Bitte neu anmelden, dann die Unterlage noch einmal öffnen." : /^(Die|Keine|OneDrive|Das|Dieser)/.test(e.message || "") ? e.message : "Die Unterlage lässt sich hier nicht anzeigen.");
    }
  }
  async function oeffnen(b) {
    const medium = (name) => RB_MEDIEN.zeigen([{ id: b.id, name }]);
    if (artVon(b.name) === "medium") return medium(b.name);
    const f = fenster(b.name || b.titel, b.id);
    await versuchen(f, async () => {
      const m = await graph(`${GRAPH}/items/${encodeURIComponent(b.id)}`);
      if (!m) throw new Error("Die Unterlage wurde nicht gefunden – evtl. verschoben oder gelöscht.");
      if (!f.offen) return;
      const name = m.name || b.name || "", art = artVon(name, m.file?.mimeType) || artVon(b.name);
      if (art === "medium") { f.el.close(); return medium(name); }
      if (!art) throw new Error(UNBEKANNT);
      if ((m.size || 0) > GRENZE) throw new Error("Die Datei ist zu groß für die Anzeige in der App.");
      const adresse = m["@microsoft.graph.downloadUrl"];
      if (art !== "office" && !adresse) throw new Error("Die Unterlage lässt sich gerade nicht laden.");
      const bytes = art === "office" ? await alsPdf(b.id) : await laden(adresse);
      if (f.offen) await zeigen(f, art === "office" ? "pdf" : art, bytes);
    });
  }
  const UNBEKANNT = "Dieser Dateityp lässt sich in der App nicht anzeigen.";
  // Anlage aus einer Mail: liegt schon im Speicher; der Ausweg führt zur ganzen Mail im OneDrive
  async function anlageOeffnen(a, id) {
    const art = artVon(a.name, a.typ);
    if (art === "medium") return RB_MEDIEN.zeigen([{ name: a.name, typ: a.typ, holen: async () => new Blob([a.bytes()], { type: a.typ }) }]);
    const f = fenster(a.name, id);
    await versuchen(f, async () => {
      if (art === "office") throw new Error("Die Anlage steckt in der E-Mail und lässt sich hier nicht umwandeln. Im OneDrive liegt die ganze E-Mail.");
      if (!art) throw new Error(UNBEKANNT);
      await zeigen(f, art, a.bytes());
    });
  }
  const zeigen = (f, art, bytes) => (art === "pdf" ? pdfZeigen(f, bytes) : art === "mail" ? mailZeigen(f, bytes) : art === "html" ? rahmen(f, { teile: [{ html: EML.text(bytes) }], anlagen: [] }) : textZeigen(f, bytes));

  /* ---------- Text, HTML, E-Mail ---------- */
  function textZeigen(f, bytes) {
    const p = document.createElement("pre"); p.className = "anz-text"; p.textContent = EML.text(bytes);
    f.inhalt.replaceChildren(p);
  }
  function rahmen(f, mail) {
    const s = EML.seite(mail), r = document.createElement("iframe");
    r.className = "anz-rahmen"; r.title = "Inhalt"; r.setAttribute("sandbox", "allow-popups allow-popups-to-escape-sandbox"); r.referrerPolicy = "no-referrer"; r.srcdoc = s.html;
    f.inhalt.className = "anz-inhalt fest"; f.inhalt.replaceChildren(r);
    if (s.netzbilder) r.insertAdjacentHTML("beforebegin", `<p class="anz-netz">${s.netzbilder === 1 ? "1 Bild" : s.netzbilder + " Bilder"} aus dem Internet nicht geladen.</p>`);
    return s;
  }
  const groesse = (n) => (n < 1e6 ? Math.max(1, Math.round(n / 1e3)) + " KB" : (n / 1e6).toFixed(1).replace(".", ",") + " MB");
  function mailZeigen(f, bytes) {
    const m = EML.lesen(bytes), s = rahmen(f, m), z = (l, w) => (w ? `<div><dt>${l}</dt><dd>${esc(w)}</dd></div>` : "");
    f.inhalt.insertAdjacentHTML("afterbegin", `<div class="anz-kopf"><h2>${esc(m.betreff || "(ohne Betreff)")}</h2><dl>${z("Von", m.von)}${z("An", m.an)}${z("Cc", m.cc)}${z("Datum", m.datum)}</dl></div>`);
    const liste = m.anlagen.filter((a) => !s.benutzt.has(a));   // im Text gezeigte Bilder nicht doppelt nennen
    if (!liste.length) return;
    f.inhalt.insertAdjacentHTML("beforeend", `<div class="anz-anlagen"><h3>${liste.length === 1 ? "1 Anlage" : liste.length + " Anlagen"}</h3><ul>${liste.map((a, i) => `<li><button type="button" data-anlage="${i}"><span>${esc(a.name)}</span><small>${groesse(a.bytes().length)}</small></button></li>`).join("")}</ul></div>`);
    f.inhalt.querySelectorAll("[data-anlage]").forEach((k) => k.addEventListener("click", () => anlageOeffnen(liste[+k.dataset.anlage], f.id)));
  }

  /* ---------- PDF ---------- */
  let bibliothek = null;
  const pdfjs = () => (bibliothek ||= import(new URL(`lib/pdfjs/pdf.min.mjs?v=${PDFJS}`, document.baseURI).href).then((L) => {
    L.GlobalWorkerOptions.workerSrc = new URL(`lib/pdfjs/pdf.worker.min.mjs?v=${PDFJS}`, document.baseURI).href; return L;
  }).catch((e) => { bibliothek = null; throw Object.assign(new Error("Das PDF lässt sich gerade nicht anzeigen. Bitte Verbindung prüfen."), { cause: e }); }));
  async function pdfZeigen(f, bytes) {
    const L = await pdfjs(); if (!f.offen) return;
    const auftrag = L.getDocument({ data: bytes.slice(), isEvalSupported: false, enableXfa: false });
    f.zu.push(() => auftrag.destroy());
    let doc;
    try { doc = await auftrag.promise; } catch (e) { if (!f.offen) return; throw new Error(e?.name === "PasswordException" ? "Das PDF ist mit einem Kennwort geschützt." : "Das PDF ist beschädigt oder nicht lesbar."); }
    const erste = await doc.getPage(1); if (!f.offen) return;
    const masse = erste.getViewport({ scale: 1 }), seiten = [];
    const ort = f.inhalt; ort.className = "anz-inhalt anz-pdf"; ort.replaceChildren();
    let zoom = 1;
    const breite = () => Math.max(100, Math.min(ort.clientWidth - 16, 1000)) * zoom;
    const legen = (s) => { s.el.style.width = breite() + "px"; s.el.style.height = breite() * s.h / s.w + "px"; };
    for (let n = 1; n <= doc.numPages; n++) {
      const el = document.createElement("div"); el.className = "anz-seite"; el.setAttribute("role", "img"); el.setAttribute("aria-label", `Seite ${n} von ${doc.numPages}`);
      const s = { n, el, w: masse.width, h: masse.height, nah: false, lauf: 0, gemalt: 0 }; el._s = s; seiten.push(s); legen(s); ort.appendChild(el);
    }
    // Nur sichtbare und benachbarte Seiten sind gezeichnet, sonst geht dem Handy bei langen PDFs der Speicher aus
    async function malen(s) {
      const b = breite(); if (!s.nah || s.gemalt === b) return;
      const lauf = ++s.lauf, p = await doc.getPage(s.n); if (lauf !== s.lauf || !f.offen) return;
      const v1 = p.getViewport({ scale: 1 }); if (v1.width !== s.w || v1.height !== s.h) { s.w = v1.width; s.h = v1.height; legen(s); }
      let k = b / s.w * Math.min(devicePixelRatio || 1, 2); k = Math.min(k, Math.sqrt(12e6 / (s.w * s.h)));   // iPhone: höchstens rund 16 Mio. Bildpunkte je Fläche
      const v = p.getViewport({ scale: k }), c = document.createElement("canvas"); c.width = Math.floor(v.width); c.height = Math.floor(v.height);
      s.arbeit?.cancel(); s.arbeit = p.render({ canvasContext: c.getContext("2d"), viewport: v });
      try { await s.arbeit.promise; } catch { return; }
      if (lauf === s.lauf && f.offen) { s.el.replaceChildren(c); s.gemalt = b; }
    }
    const weg = (s) => { s.lauf++; s.arbeit?.cancel(); s.arbeit = null; const c = s.el.firstChild; if (c) { c.width = c.height = 0; c.remove(); } s.gemalt = 0; };
    const sicht = new IntersectionObserver((l) => l.forEach((e) => { const s = e.target._s; s.nah = e.isIntersecting; if (s.nah) malen(s).catch((x) => console.warn("PDF-Seite", x)); else weg(s); }), { root: ort, rootMargin: "100% 50%" });
    seiten.forEach((s) => sicht.observe(s.el));
    const knoepfe = f.el.querySelector(".anz-zoom"); knoepfe.hidden = false;
    const zoomen = (z, x = ort.clientWidth / 2, y = ort.clientHeight / 2) => {
      z = Math.max(1, Math.min(5, z)); if (z === zoom) return;
      const fx = (ort.scrollLeft + x) / zoom, fy = (ort.scrollTop + y) / zoom; zoom = z;
      seiten.forEach(legen); ort.scrollLeft = fx * z - x; ort.scrollTop = fy * z - y;
      seiten.forEach((s) => malen(s).catch(() => {})); knopf();
    };
    const knopf = () => { knoepfe.querySelector('[data-z="-1"]').disabled = zoom <= 1; knoepfe.querySelector('[data-z="1"]').disabled = zoom >= 5; };
    knopf(); knoepfe.querySelectorAll("[data-z]").forEach((k) => k.addEventListener("click", () => zoomen(+k.dataset.z > 0 ? zoom * 1.5 : zoom / 1.5 < 1.1 ? 1 : zoom / 1.5)));
    // Zwei Finger
    let g = null; const abstand = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    ort.addEventListener("touchstart", (e) => { g = e.touches.length === 2 ? { a: abstand(e.touches), z: zoom } : null; }, { passive: true });
    ort.addEventListener("touchmove", (e) => {
      if (!g || e.touches.length < 2) return; e.preventDefault(); const r = ort.getBoundingClientRect();
      zoomen(g.z * abstand(e.touches) / g.a, (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left, (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top);
    }, { passive: false });
    f.el.addEventListener("gesturestart", (e) => e.preventDefault());   // iOS: nicht die ganze Seite zoomen
    const drehen = () => { seiten.forEach(legen); seiten.forEach((s) => malen(s).catch(() => {})); };
    addEventListener("resize", drehen);
    f.zu.push(() => { sicht.disconnect(); removeEventListener("resize", drehen); seiten.forEach(weg); });
  }
  return { oeffnen, artVon };
})();
