/* Kalender – Erledigte Aufgaben lesbar im OneDrive ablegen (C157).
   Je abgehakter Aufgabe ein Ordner „JJJJ-MM-TT Titel“ mit Aufgabenblatt (PDF) und allen Unterlagen im Original;
   ohne Unterlagen nur das PDF. Ort: Mehr → „Erledigte Aufgaben ablegen“ (darunter je Jahr ein Ordner) oder je Aufgabe.
   Grundlage ist das Archiv in der Kalender-Datei (C131): Was dort noch nicht „fertig“ ist, wird beim nächsten Öffnen
   nachgeholt (ohne Netz, App geschlossen). Neue Felder, nur ergänzt:
     d.aufgabenAblage { ordner, id, ab }        gewählter Ort; id = feste OneDrive-Kennung, folgt beim Verschieben
     aufgabe.anlagen [{ art, id, name, ordner }] weitere Unterlagen neben „bezug“
     aufgabe.ablageOrdner { ordner, id }         abweichender Ort dieser Aufgabe
     archiv[].ablage { name, am, geraet, ordnerId, fertig, id, url, pfad, fehlt } */
"use strict";
const unterlagen = (x) => {
  const da = new Set();
  return [x?.bezug, ...(Array.isArray(x?.anlagen) ? x.anlagen : [])].filter((b) => {
    if (!b || typeof b !== "object") return false;
    const k = b.id || b.url || b.name; if (k && da.has(k)) return false;
    da.add(k); return true;
  });
};
const dateiName = (t, max = 90) => String(t || "").replace(/[\\/:*?"<>|#%\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max).replace(/^[~. ]+|[. ]+$/g, "") || "Aufgabe";

const ABLAGE = (() => {
  const WARTEN = 10e3, SPERRE = 10 * 60e3, probleme = new Map();
  const geraet = () => { let g = LS.get("geraet", ""); if (!g) { g = uid(); LS.set("geraet", g); } return g; };
  const itemUrl = (id) => `${GRAPH}/items/${encodeURIComponent(id)}`;
  const einstellung = () => S.daten?.aufgabenAblage || null;
  function ziel(e) {
    const eigen = e.eintrag?.ablageOrdner;
    if (eigen?.id) return { ...eigen, eigen: true };
    const c = einstellung();
    return c?.id && String(e.am) >= String(c.ab || "") ? { ...c, eigen: false } : null;
  }
  // Müll-Erinnerungen aus dem Abfallkalender bleiben nur im Archiv der App (sonst über 100 Blätter im Jahr)
  const gemeint = (e) => e.grund === "erledigt" && e.art !== "termin" && !e.zurueck && e.eintrag?.quelle !== "abfallkalender";
  const wartet = (e) => gemeint(e) && !e.ablage?.fertig && !!ziel(e);
  const wartend = () => (S.daten?.archiv || []).filter(wartet);
  const aeltere = () => (S.daten?.archiv || []).filter((e) => gemeint(e) && !e.ablage?.fertig && !ziel(e));

  /* ---------- OneDrive ---------- */
  function pfadVon(it) {
    let p = String(it?.parentReference?.path || "").split("root:").slice(1).join("root:");
    try { p = decodeURIComponent(p); } catch { /* Name mit % */ }
    return pfadSauber(p);
  }
  async function kind(elternId, name) {
    const url = `${itemUrl(elternId)}:/${encodeURIComponent(name)}`;
    const da = await graph(url);
    if (da?.folder) return da;
    try { return await graph(`${itemUrl(elternId)}/children`, { method: "POST", body: { name, folder: {}, "@microsoft.graph.conflictBehavior": "fail" } }); }
    catch (e) { const nochmal = await graph(url); if (nochmal?.folder) return nochmal; throw e; }
  }
  async function inhalt(ordnerId) {
    let url = `${itemUrl(ordnerId)}/children?$select=id,name&$top=200`; const m = new Map();
    while (url) { const j = await graph(url); for (const i of j?.value || []) m.set(i.name.toLowerCase(), i); url = j?.["@odata.nextLink"] || null; }
    return m;
  }
  // Kopieren läuft in OneDrive im Hintergrund (Antwort 202 ohne Inhalt); fertig ist es, wenn die Datei im Ziel steht
  async function kopieren(it, ordnerId, name) {
    const tok = await AUTH.token(); if (!tok) throw new NichtAngemeldet();
    const res = await fetch(`${itemUrl(it.id)}/copy`, { method: "POST", headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" },
      body: JSON.stringify({ parentReference: { ...(it.parentReference?.driveId ? { driveId: it.parentReference.driveId } : {}), id: ordnerId }, name }) });
    if (!res.ok) throw new Error(`„${name}“ konnte nicht kopiert werden (${res.status})`);
  }
  async function abwarten(ordnerId, namen) {
    for (let i = 0; i < 20; i++) {
      const da = await inhalt(ordnerId);
      if (namen.every((n) => da.has(n.toLowerCase()))) return;
      await new Promise((r) => setTimeout(r, i < 4 ? 700 : 2000));
    }
    throw new Error("OneDrive kopiert noch. Die Ablage wird beim nächsten Öffnen abgeschlossen.");
  }
  // Datei vom Gerät an eine Aufgabe hängen; ab 4 MB in Stücken
  async function hochladen(datei) {
    await OD.ordnerSicher(CFG.anhaenge);
    const url = pfadUrl(`${CFG.anhaenge}/${dateiName(datei.name, 140)}`);
    let erg;
    if (datei.size <= 4 * 1048576) erg = await graph(`${url}:/content?@microsoft.graph.conflictBehavior=rename`, { method: "PUT", body: datei, headers: { "Content-Type": datei.type || "application/octet-stream" } });
    else {
      const s = await graph(`${url}:/createUploadSession`, { method: "POST", body: { item: { "@microsoft.graph.conflictBehavior": "rename" } } });
      if (!s?.uploadUrl) throw new Error(`„${datei.name}“ konnte nicht hochgeladen werden.`);
      const STUECK = 16 * 327680;
      for (let ab = 0; ab < datei.size; ab += STUECK) {
        const bis = Math.min(ab + STUECK, datei.size);
        let r = null, f = null;
        try { r = await fetch(s.uploadUrl, { method: "PUT", headers: { "Content-Range": `bytes ${ab}-${bis - 1}/${datei.size}` }, body: datei.slice(ab, bis) }); } catch (e) { f = e; }
        // C208: Nimmt OneDrive die Teilstück-Adresse gar nicht an, geht die Datei in einem Stück mit Anmeldung
        if (!ab && (f || [401, 403].includes(r.status)) && navigator.onLine !== false) {
          r = await window.RB_LADEN.ganzHochladen(`${url}:/content?@microsoft.graph.conflictBehavior=rename`, datei);
          if (r.ok) { erg = await r.json(); break; }
        } else if (f) throw f;
        if (!r.ok) throw new Error(`„${datei.name}“ konnte nicht hochgeladen werden (${r.status}).`);
        if (bis === datei.size) erg = await r.json();
      }
    }
    if (!erg?.id) throw new Error(`„${datei.name}“ konnte nicht hochgeladen werden.`);
    return { art: /\.(eml|msg)$/i.test(erg.name) ? "mail" : "datei", id: erg.id, name: erg.name, ordner: CFG.anhaenge };
  }

  /* ---------- Aufgabenblatt ---------- */
  function blatt(e, teile) {
    const x = e.eintrag || {}, wann = (iso) => (iso ? `${wochentag(iso)} ${datumDe(iso)}` : "");
    const p = PDFBLATT.neu(x.titel || "Aufgabe", `Rüb-Verwaltung · Aufgabenblatt, erstellt ${amText(new Date().toISOString())}`);
    p.titel(x.titel || "(ohne Titel)");
    p.feld("Erledigt", amText(e.am) + (e.wer ? ` von ${e.wer}` : ""));
    p.feld("Fällig war", x.faellig ? wann(x.faellig) + (x.zeit ? `, ${x.zeit}${x.zeitEnde ? "–" + x.zeitEnde : ""} Uhr` : "") : "");
    p.feld("Wiederholung", x.rhythmus ? rhythmusText(x.rhythmus) : "");
    p.feld("Person", x.person); p.feld("Bereich", x.bereich); p.feld("Ort", x.ort);
    p.feld("Angelegt", x.angelegt ? amText(x.angelegt) + (x.von ? ` von ${x.von}` : "") : "");
    if (x.anleitung) p.kapitel("Anleitung").text(x.anleitung);
    if (x.notiz) p.kapitel("Notiz").text(x.notiz);
    if (x.kommentare?.length) { p.kapitel("Kommentare"); for (const c of x.kommentare) p.text(`${c.von || "?"} · ${amText(c.am)}`, { gr: 9, farbe: "0.4 0.4 0.4" }).text(c.text, { nach: 5 }); }
    if (teile.length) {
      p.kapitel(`Unterlagen (${teile.length})`);
      for (const t of teile) p.text(t.name, { fett: true, link: t.url || "" }).text(t.text, { gr: 9, farbe: "0.4 0.4 0.4", nach: 5 });
    }
    return p.fertig();
  }

  /* ---------- Ablegen ---------- */
  const eintragIn = (d, aid) => (d.archiv || []).find((y) => y.id === aid);
  async function merken(aid, felder) {
    return speichern((d) => { const y = eintragIn(d, aid); if (!y || y.zurueck) return null; y.ablage = { ...(y.ablage || {}), ...felder }; return JSON.parse(JSON.stringify(y)); });
  }
  // Nur ein Gerät legt ab: Reservierung über die Kalender-Datei (ETag), nach 10 Minuten darf ein anderes weitermachen
  const fremd = (a) => a?.am && !a.fertig && a.geraet !== geraet() && Date.now() - Date.parse(a.am) < SPERRE;
  async function reservieren(aid) {
    return speichern((d) => {
      const y = eintragIn(d, aid);
      if (!y || !gemeint(y) || y.ablage?.fertig || fremd(y.ablage)) return null;
      y.ablage = { ...(y.ablage || {}), geraet: geraet(), am: new Date().toISOString() };
      return JSON.parse(JSON.stringify(y));
    });
  }
  async function zielordner(z, e) {
    const it = await graph(`${itemUrl(z.id)}?$select=id,name,folder,parentReference`);
    if (!it?.folder) throw new Error(`Der Ablageordner „${z.ordner}“ wurde nicht gefunden (gelöscht?). Bitte ${z.eigen ? "in der Aufgabe" : "unter Mehr"} neu wählen.`);
    const pfad = [pfadVon(it), it.name].filter(Boolean).join("/");
    if (z.eigen) return { id: it.id, pfad, wurzel: pfad };
    const jahr = tagVon(e).slice(0, 4);
    return { id: (await kind(it.id, jahr)).id, pfad: `${pfad}/${jahr}`, wurzel: pfad };
  }
  const tagVon = (e) => { const t = new Date(e.am); return isNaN(t) ? String(e.am).slice(0, 10) : t.toLocaleDateString("sv"); };
  // Eigene Kopie im Anhänge-Ordner, die sonst niemand braucht: verschieben (keine Doppel). Alles andere bleibt, wo es ist, und wird kopiert.
  function verschiebbar(it, e) {
    if (e.eintrag?.rhythmus || ordnerKlein(pfadVon(it)) !== ordnerKlein(op(CFG.anhaenge))) return false;
    const d = S.daten, nutzt = (x) => unterlagen(x).some((b) => b.id === it.id);
    return !d.aufgaben.some(nutzt) && !d.termine.some(nutzt) && !(d.archiv || []).some((y) => y.id !== e.id && nutzt(y.eintrag));
  }
  async function ablegen(aid) {
    const vor = eintragIn(S.daten, aid), z = vor && ziel(vor); if (!z) return null;
    const ort = await zielordner(z, vor);   // zuerst: fehlt der Ordner, wird nichts geschrieben
    const e = await reservieren(aid);
    if (!e || S.offline) return null;
    const name = `${tagVon(e)} ${dateiName(e.eintrag?.titel)}`;
    const teile = [], fehlt = [];
    for (const b of unterlagen(e.eintrag)) {
      const it = b.id ? await graph(`${itemUrl(b.id)}?$select=id,name,folder,file,webUrl,parentReference`) : null;
      if (it?.file) teile.push({ it, name: it.name });
      else if (it) teile.push({ name: it.name, url: it.webUrl, text: "Ordner im OneDrive, nur verlinkt" });
      else if (b.id) { fehlt.push(b.name || b.titel || "Unterlage"); teile.push({ name: b.name || b.titel || "Unterlage", text: "Beim Ablegen nicht mehr im OneDrive gefunden" }); }
      else { fehlt.push(b.titel || b.name || "E-Mail"); teile.push({ name: b.titel || b.name || "E-Mail", url: /^https:/i.test(b.url || "") ? b.url : "", text: "Liegt nur in Outlook, hier nur der Link" }); }
    }
    const dateien = teile.filter((t) => t.it);
    let ergebnis, pfad;
    if (dateien.length) {
      let ordner = e.ablage.ordnerId ? await graph(`${itemUrl(e.ablage.ordnerId)}?$select=id,name,folder,webUrl`) : null;
      if (!ordner) {
        ordner = await graph(`${itemUrl(ort.id)}/children`, { method: "POST", body: { name, folder: {}, "@microsoft.graph.conflictBehavior": "rename" } });
        if (!(await merken(aid, { ordnerId: ordner.id }))) return null;
      }
      const da = await inhalt(ordner.id), blattName = "Aufgabenblatt.pdf", belegt = new Set([blattName.toLowerCase()]);
      for (const t of dateien) {   // gleiche Namen unterscheiden; Reihenfolge ist fest, daher beim Wiederholen dieselben Namen
        const m = /^(.*?)(\.[^.]*)?$/.exec(t.name); let n = t.name;
        for (let i = 2; belegt.has(n.toLowerCase()); i++) n = `${m[1]} (${i})${m[2] || ""}`;
        belegt.add(n.toLowerCase()); t.name = n;
      }
      for (const t of dateien) {
        const her = pfadVon(t.it);
        if (t.it.parentReference?.id === ordner.id || da.has(t.name.toLowerCase())) { t.text = "Liegt in diesem Ordner"; continue; }
        if (verschiebbar(t.it, e)) { await graph(itemUrl(t.it.id), { method: "PATCH", body: { parentReference: { id: ordner.id }, name: t.name } }); t.text = "Liegt in diesem Ordner"; }
        else { await kopieren(t.it, ordner.id, t.name); t.text = `Kopie in diesem Ordner, Original in „${her || "OneDrive"}“`; }
      }
      await abwarten(ordner.id, dateien.map((t) => t.name));
      await graph(`${itemUrl(ordner.id)}:/${encodeURIComponent(blattName)}:/content`, { method: "PUT", body: blatt(e, teile), headers: { "Content-Type": "application/pdf" } });
      ergebnis = ordner; pfad = `${ort.pfad}/${ordner.name || name}`;
    } else {
      ergebnis = await graph(`${itemUrl(ort.id)}:/${encodeURIComponent(name + ".pdf")}:/content?@microsoft.graph.conflictBehavior=rename`, { method: "PUT", body: blatt(e, teile), headers: { "Content-Type": "application/pdf" } });
      pfad = `${ort.pfad}/${ergebnis.name || name + ".pdf"}`;
    }
    await speichern((d) => {
      const y = eintragIn(d, aid);
      if (y) y.ablage = { ...(y.ablage || {}), fertig: new Date().toISOString(), id: ergebnis.id, url: ergebnis.webUrl || "", pfad, ...(fehlt.length ? { fehlt } : {}) };
      if (!z.eigen && d.aufgabenAblage?.id === z.id && d.aufgabenAblage.ordner !== ort.wurzel) d.aufgabenAblage.ordner = ort.wurzel;   // Ordner wurde verschoben
    });
    return { titel: e.eintrag?.titel || "", pfad, fehlt };
  }

  /* ---------- Ablauf ---------- */
  let laeuft = null, uhr = 0;
  async function lauf() {
    if (!S.daten || S.offline || S.nurLesen || OFFLINE.offen()) return;
    const fertig = []; let fehlerText = "";
    for (const { id, am } of wartend()) {
      const e = eintragIn(S.daten, id);
      if (!e || !wartet(e) || fremd(e.ablage)) continue;
      if (Date.now() - Date.parse(am) < WARTEN) { bald(WARTEN); continue; }   // „Rückgängig“ abwarten
      try { const r = await ablegen(id); probleme.delete(id); if (r) fertig.push(r); }
      catch (err) {
        if (err instanceof NichtAngemeldet || NACHHOLEN.istNetzfehler(err)) return;
        console.warn("Ablage", err); fehlerText = err.message || String(err); probleme.set(id, fehlerText);
      }
    }
    const fehlt = fertig.flatMap((r) => r.fehlt);
    if (fehlerText) status(`Ablage noch offen: ${fehlerText}`, true);
    else if (fehlt.length) status(`Abgelegt, aber ohne ${fehlt.length === 1 ? `„${fehlt[0]}“` : `${fehlt.length} Unterlagen`} (Grund steht im Aufgabenblatt)`, true);
    else if (fertig.length) status(fertig.length === 1 ? `Im OneDrive abgelegt: ${fertig[0].titel}` : `${fertig.length} Aufgaben im OneDrive abgelegt`);
    if ((fertig.length || fehlerText) && aktuellerBereich() === "mehr" && !blattOffen()) render();
  }
  function bald(ms = 1500) { clearTimeout(uhr); uhr = setTimeout(jetzt, ms); }
  function jetzt() { return (laeuft ||= lauf().catch((e) => console.warn("Ablage", e)).finally(() => { laeuft = null; })); }

  // Gewählten Ordner prüfen (fehlt er: nach Rückfrage anlegen) und mit fester Kennung merken; null = abgebrochen
  async function ordnerWaehlen(pfad) {
    const p = pfadSauber(op(pfadSauber(pfad)));
    if (!p) throw new Error("Bitte einen Ordner wählen.");
    if (/(^|\/)0 Sicherung/i.test(p)) throw new Error("Im Sicherungsordner wird nichts abgelegt.");
    const da = await OD.element(p);
    if (da && !da.folder) throw new Error(`„${p}“ ist kein Ordner.`);
    if (!da && !(await frage("Ordner anlegen?", `„${p}“ gibt es im OneDrive noch nicht. Neu anlegen?`, { ja: "Anlegen" }))) return null;
    return { ordner: p, id: da?.id || (await OD.ordnerSicher(p)) };
  }
  function einstellBlatt() {
    const c = einstellung(), alt = aeltere().length;
    const dlg = blattOeffnen(blattHtml("Erledigte Aufgaben ablegen", `
      <p class="hinweis" style="margin:0 4px 8px">Beim Abhaken entsteht hier je Aufgabe ein Ordner mit Aufgabenblatt (PDF) und allen Unterlagen, sortiert nach Jahr. Ohne Unterlagen nur das PDF.</p>
      <div class="feldgruppe" id="ab-gruppe">${feld("ab-ordner", "Ordner im OneDrive", c?.ordner || op(CFG.erledigt))}</div>
      ${alt ? `<label class="eintrag"><input type="checkbox" id="ab-alt"><span class="e-text">Ältere erledigte Aufgaben auch ablegen (${alt})</span></label>` : ""}`,
      `${c?.id ? `<button type="button" class="knopf" id="ab-aus">Ausschalten</button>` : `<button type="button" class="knopf" data-zu>Abbrechen</button>`}<button type="submit" class="knopf primaer">Sichern</button>`, "abform"));
    BAUM.anhaengen($("#ab-ordner", dlg), $("#ab-ordner", dlg).closest(".feld"));
    $("#ab-aus", dlg)?.addEventListener("click", async () => {
      try { await speichern((d) => { if (d.aufgabenAblage) d.aufgabenAblage = { ...d.aufgabenAblage, id: "" }; }); dlg.close(); status("Ablage ausgeschaltet. Abgelegtes bleibt."); render(); } catch (e) { fehler(e); }
    });
    $("#abform", dlg).addEventListener("submit", async (ev) => {
      ev.preventDefault();
      if (!$("#ab-ordner", dlg).value.trim()) { $("#ab-ordner", dlg).focus(); status("Bitte einen Ordner wählen.", true); return; }
      const knopf = $("[type=submit]", dlg); knopf.disabled = true;
      try {
        const o = await ordnerWaehlen($("#ab-ordner", dlg).value);
        if (!o) return;
        const auchAlte = !!$("#ab-alt", dlg)?.checked;
        await speichern((d) => { const v = d.aufgabenAblage; d.aufgabenAblage = { ...(v || {}), ...o, ab: auchAlte ? "" : v?.id ? v.ab ?? "" : new Date().toISOString() }; });
        dlg.close(); status("Ablageort gesichert"); render(); bald();
      } catch (e) { fehler(e); } finally { knopf.disabled = false; }
    });
  }
  const mehrHtml = () => { const c = einstellung(), n = wartend().length;
    return `<button class="eintrag" id="m-ablage"><span class="e-text">Erledigte Aufgaben ablegen<span class="e-sub">${c?.id ? `${esc(c.ordner)}${n ? ` · ${n} noch offen` : ""}` : "Noch kein Ordner gewählt. Danach legt die App jede abgehakte Aufgabe mit PDF und Unterlagen im OneDrive ab."}</span></span>${ic("pfeil", "pfeil")}</button>`; };
  function detailHtml(e) {
    if (!gemeint(e)) return "";
    const a = e.ablage, text = a?.fertig ? a.pfad : probleme.get(e.id) || (ziel(e) ? "Wird abgelegt, sobald die App online ist" : "");
    if (!text) return "";
    return `<div class="bezug"><span class="bezug-text"><span class="lbl">Ablage im OneDrive</span>${esc(text)}${a?.fehlt?.length ? `<span class="leise">Fehlt: ${a.fehlt.map(esc).join(", ")}</span>` : ""}</span>
      ${a?.fertig ? `<button type="button" class="knopf-klein" id="ar-ablage">Öffnen</button>` : ""}</div>`;
  }
  return { bald, jetzt, wartend, hochladen, ordnerWaehlen, einstellBlatt, einstellung, mehrHtml, detailHtml };
})();
