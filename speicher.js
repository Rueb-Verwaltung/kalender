/* Kalender – Anmeldung und OneDrive.
   Alles läuft direkt zwischen Gerät und eigenem OneDrive (Microsoft Graph), kein anderer Server.
   Anmeldung wie Real Cash und Scan-Eingang (OAuth 2.0 mit PKCE, ohne Zusatzbibliothek). */
"use strict";

const CFG = window.KAL_CONFIG || {};
const LS = {
  get(k, d) { try { const v = localStorage.getItem("ka." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("ka." + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem("ka." + k); } catch {} },
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

class NichtAngemeldet extends Error {}
class Konflikt extends Error {}

function jwtKonto(idToken) {
  try {
    let b = idToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    b += "=".repeat((4 - (b.length % 4)) % 4);
    const c = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b), (x) => x.charCodeAt(0))));
    const mail = c.preferred_username || c.email || c.upn || "";
    return mail || c.name ? { name: c.name || "", mail } : null;
  } catch { return null; }
}

/* ---------- Anmeldung ---------- */
const AUTH = {
  scope: "openid profile offline_access Files.ReadWrite",
  basis() { return `https://login.microsoftonline.com/${CFG.tenantId || "organizations"}/oauth2/v2.0`; },
  redirect() { return location.origin + location.pathname; },
  b64url(buf) { return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); },
  async anmelden() {
    const verifier = this.b64url(crypto.getRandomValues(new Uint8Array(48)));
    const challenge = this.b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
    const state = uid() + uid();
    LS.set("pkce", { verifier, state, hash: location.hash });
    const q = new URLSearchParams({
      client_id: CFG.clientId, response_type: "code", redirect_uri: this.redirect(), response_mode: "query",
      scope: this.scope, state, code_challenge: challenge, code_challenge_method: "S256", prompt: "select_account",
    });
    location.assign(`${this.basis()}/authorize?${q}`);
  },
  async tokenAnfragen(params) {
    const res = await fetch(`${this.basis()}/token`, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: CFG.clientId, scope: this.scope, ...params }),
    });
    const j = await res.json();
    if (!res.ok) throw new Error(j.error_description || j.error || "Anmeldung fehlgeschlagen");
    const t = { access: j.access_token, refresh: j.refresh_token, ablauf: Date.now() + (j.expires_in - 60) * 1000 };
    LS.set("token", t);
    const konto = jwtKonto(j.id_token);
    if (konto) LS.set("konto", konto);
    return t;
  },
  async rueckkehr() {
    const q = new URLSearchParams(location.search);
    if (!q.has("code") && !q.has("error")) return false;
    const pk = LS.get("pkce", null);
    LS.del("pkce");
    history.replaceState(null, "", this.redirect() + (pk?.hash || "#kalender"));
    if (q.has("error")) throw new Error(q.get("error_description") || q.get("error"));
    if (!pk || pk.state !== q.get("state")) throw new Error("Anmeldung ungültig – bitte erneut versuchen.");
    await this.tokenAnfragen({ grant_type: "authorization_code", code: q.get("code"), redirect_uri: this.redirect(), code_verifier: pk.verifier });
    return true;
  },
  async token() {
    const t = LS.get("token", null);
    if (!t) return null;
    if (t.access && Date.now() < t.ablauf) return t.access;
    if (!t.refresh) return null;
    try { return (await this.tokenAnfragen({ grant_type: "refresh_token", refresh_token: t.refresh })).access; }
    catch (e) { if (NACHHOLEN.istNetzfehler(e)) throw e; LS.del("token"); return null; }  // ohne Netz angemeldet bleiben
  },
  abmelden() { LS.del("token"); LS.del("konto"); location.hash = "#kalender"; location.reload(); },
};

// Robuste Anmeldung für alle Module (anmeldung-teilen.js, C136); ohne den Baustein gilt der Code oben
window.RB_ANMELDUNG?.haerten(AUTH, "ka.", "#kalender");

/* ---------- Microsoft Graph ---------- */
const GRAPH = "https://graph.microsoft.com/v1.0/me/drive";
const op = (p) => (window.ORDNER ? ORDNER.pfad(p) : p);  // Speicherort nach Ordner-Umzug (ordner.js)
const pfadUrl = (pfad) => `${GRAPH}/root:/${op(pfad).split("/").filter(Boolean).map(encodeURIComponent).join("/")}`;

async function graph(url, { method = "GET", body, headers = {} } = {}) {
  const tok = await AUTH.token();
  if (!tok) throw new NichtAngemeldet();
  const h = { Authorization: "Bearer " + tok, ...headers };
  if (body !== undefined && typeof body === "object" && !(body instanceof Blob) && !(body instanceof ArrayBuffer) && !(body instanceof Uint8Array)) {
    h["Content-Type"] = "application/json"; body = JSON.stringify(body);
  }
  const res = await fetch(url, { method, headers: h, body, cache: "no-store" });
  if (res.status === 401) { LS.del("token"); throw new NichtAngemeldet(); }
  if (res.status === 404) return null;
  if (res.status === 412) throw new Konflikt();
  if (!res.ok) {
    let msg = "";
    try { msg = (await res.json()).error?.message || ""; } catch {}
    throw Object.assign(new Error(msg || `OneDrive-Fehler (${res.status})`), { status: res.status });
  }
  return res.status === 204 ? true : res.json();
}

const OD = {
  async element(pfad) { return graph(`${pfadUrl(pfad)}?$select=id,name,folder,file,eTag`); },
  async ordnerSicher(pfad) {
    pfad = op(pfad);   // neue Ordner im gemeinsamen Hauptordner anlegen (C139)
    const da = await this.element(pfad);
    if (da) { if (!da.folder) throw new Error(`„${pfad}“ ist kein Ordner.`); return da.id; }
    const teile = pfad.split("/").filter(Boolean), name = teile.pop();
    const elternUrl = teile.length ? `${pfadUrl(teile.join("/"))}:/children` : `${GRAPH}/root/children`;
    if (teile.length) await this.ordnerSicher(teile.join("/"));
    const neu = await graph(elternUrl, { method: "POST", body: { name, folder: {}, "@microsoft.graph.conflictBehavior": "fail" } });
    return neu.id;
  },
  async jsonLesen(pfad) {
    const meta = await graph(`${pfadUrl(pfad)}?select=id,eTag,@microsoft.graph.downloadUrl`);
    if (!meta) return null;
    const res = await window.RB_LADEN.datei(meta);
    if (!res.ok) throw new Error(`„${pfad}“ konnte nicht geladen werden (${res.status})`);
    const text = await res.text();
    try { return { daten: JSON.parse(text), etag: meta.eTag, text }; }
    catch { throw new Error(`„${pfad}“ ist keine gültige JSON-Datei.`); }
  },
  // Datensicherung: einmal je Sitzung vor dem ersten Speichern den bisherigen Stand nach
  // „<Ordner>/Sicherung/<Name>-JJJJ-MM-TT.json“ kopieren. Gibt es die Datei des Tages schon, bleibt sie.
  // Fehler blockieren das Speichern nicht, werden aber gemeldet (TAGESSICHERUNG in nachholen.js, C245).
  async sichern(pfad, text) {
    const tag = new Date().toLocaleDateString("sv"), schl = pfad + tag;
    if (!text) return;
    if (OD._gesichert?.[schl]) { window.TAGESSICHERUNG?.da("Kalender"); return; }   // auch wenn ein gleichzeitiges Speichern gesichert hat
    try {
      const teile = pfad.split("/"), name = teile.pop().replace(/\.json$/, "");
      const ordner = [...teile, "Sicherung"].join("/");
      await this.ordnerSicher(ordner).catch((e) => { if (e.status !== 409) throw e; });   // 409: anderes Gerät hat ihn gerade angelegt
      const da = await graph(`${pfadUrl(`${ordner}/${name}-${tag}.json`)}:/content?@microsoft.graph.conflictBehavior=fail`, { method: "PUT", body: text, headers: { "Content-Type": "application/json" } })
        .catch((e) => { if (e.status === 409 || e instanceof Konflikt) return true; throw e; });   // Sicherung des Tages gibt es schon
      if (!da) throw new Error("Speicherort nicht gefunden (404)");
    } catch (e) { window.TAGESSICHERUNG?.fehlt("Kalender", e); return; }
    window.TAGESSICHERUNG?.da("Kalender");
    (OD._gesichert ||= {})[schl] = true;
  },
  async jsonSchreiben(pfad, daten, etag) {
    // Datenwächter: letzter Stand aus dem OneDrive (S.text) gegen die neue Fassung
    if (etag && pfad === CFG.datei && S.text) { let alt = null; try { alt = JSON.parse(S.text); } catch {} DATENWAECHTER.schuetzen(alt, daten, pfad.split("/").pop()); }
    const h = etag ? { "If-Match": etag } : {};
    const m = await graph(`${pfadUrl(pfad)}:/content`, { method: "PUT", body: JSON.stringify(daten, null, 1), headers: { ...h, "Content-Type": "application/json" } });
    if (m && pfad === CFG.datei) window.TAGESSICHERUNG?.gespeichert("Kalender");
    return m.eTag;
  },
  // Inhalt einer Datei aus einer Ordnerliste (laden.js, C208)
  async listenJson(f) {
    const res = await window.RB_LADEN.datei(f); if (!res.ok) throw new Error(`OneDrive-Fehler (${res.status})`);
    return res.json();
  },
  async loeschen(pfad) { return graph(pfadUrl(pfad), { method: "DELETE" }); },
  async liste(pfad) { const j = await graph(`${pfadUrl(pfad)}:/children?$select=id,name,file,lastModifiedDateTime,@microsoft.graph.downloadUrl&$top=200`); return j?.value || []; },
  // Datei schreiben (überschreibt); bis 4 MB
  async dateiSchreiben(pfad, inhalt, typ) {
    return graph(`${pfadUrl(pfad)}:/content`, { method: "PUT", body: inhalt, headers: { "Content-Type": typ } });
  },
};

/* ---------- Daten ---------- */
/* ---------- Datenerhalt ab Go-Live ----------
   DATENFORMAT zählt nur hoch, wenn sich der Aufbau der Datei ändert (nur ergänzen, nie umbenennen).
   Findet eine ältere App eine neuere Datei, speichert sie nicht – sonst gingen neue Felder verloren. */
const DATENFORMAT = 1;
const NEUERE_DATEN = "Deine Daten wurden mit einer neueren App-Version gespeichert. Bitte die App neu laden (Seite aktualisieren), dann klappt das Speichern wieder.";
const zuNeu = (d) => Number(d?.version || 1) > DATENFORMAT;
const leer = () => ({ version: 1, termine: [], aufgaben: [], verlauf: [], export: null });
const S = { daten: null, etag: null, geladenUm: 0 };

// Schneller Start (C196): letzten Stand dieses Geräts sofort zeigen, OneDrive lädt dahinter.
// S.vorab = laufendes erstes Laden. Bis es fertig ist, wird nichts geschrieben: speichern() wartet darauf.
function ausSpeicher() {
  const c = OFFLINE.offen()?.lokal || LS.get("cache", null)?.daten;
  if (!c) return false;
  S.daten = { ...leer(), ...c }; S.nurLesen = zuNeu(S.daten); S.geladenUm = Date.now();
  return true;
}
function ladenStarten() { const p = laden(); S.vorab = p; p.catch(() => {}); return p; }
async function frischAbwarten() {
  if (S.vorab) await S.vorab.catch(() => ladenStarten());
  else if (S.offline && !S.etag && !OFFLINE.offen()) await laden();   // ohne Netz gestartet: nie den alten Stand über den neueren schreiben
}

async function laden() {
  let j;
  try {
    await window.ORDNER?.klaeren(await AUTH.token());
    j = await OD.jsonLesen(CFG.datei);
  } catch (e) {
    // Ohne Netz: eigene Offline-Eingaben oder den letzten Stand dieses Geräts zeigen – die App bleibt benutzbar
    const c = NACHHOLEN.istNetzfehler(e) && (OFFLINE.offen()?.lokal || LS.get("cache", null)?.daten);
    if (!c) throw e;
    S.daten = { ...leer(), ...c };
    S.nurLesen = zuNeu(S.daten);
    S.offline = true;
    S.vorab = null;
    S.geladenUm = Date.now();
    return;
  }
  S.offline = false;
  S.daten = { ...leer(), ...(j?.daten || {}) };
  S.etag = j?.etag || null;
  S.text = j?.text || null;
  S.nurLesen = zuNeu(S.daten);
  S.geladenUm = Date.now();
  S.vorab = null;
  LS.set("cache", { daten: S.daten, zeit: Date.now() });
  if (OFFLINE.offen() && !OFFLINE.laeuft) {
    await OFFLINE.nachholen();
    if (OFFLINE.offen()) S.daten = { ...leer(), ...OFFLINE.offen().lokal };
  }
  await Promise.all([
    vorschlaegeLesen().then((v) => { S.vorschlaege = v; }).catch((e) => { console.warn("Eingang", e); S.vorschlaege = S.vorschlaege || []; }),
    wiedervorlagenLesen().then((v) => { S.wv = v; }).catch((e) => { console.warn("Wiedervorlage", e); S.wv = S.wv || []; }),
  ]);
}

// Offline-Eingaben (siehe nachholen.js): ohne Netz auf dem Gerät merken, beim nächsten Online-Gang nachtragen
const OFFLINE = NACHHOLEN.neu({
  schluessel: "ka.offline",
  async lesen() {
    await window.ORDNER?.klaeren(await AUTH.token());
    const j = await OD.jsonLesen(CFG.datei);
    S.text = j?.text || null;
    return { daten: { ...leer(), ...(j?.daten || {}) }, etag: j?.etag || null };
  },
  async schreiben(daten, etag) {
    if (zuNeu(daten)) throw new Error(NEUERE_DATEN);
    if (!etag) await OD.ordnerSicher(CFG.datei.split("/").slice(0, -1).join("/"));
    else await OD.sichern(CFG.datei, S.text);
    S.etag = await OD.jsonSchreiben(CFG.datei, daten, etag);
    S.daten = daten; S.text = JSON.stringify(daten, null, 1); S.offline = false; S.geladenUm = Date.now();
    LS.set("cache", { daten, zeit: Date.now() });
  },
  istKonflikt: (e) => e instanceof Konflikt,
  async sichern(fern) {
    const teile = CFG.datei.split("/"), name = teile.pop().replace(/\.json$/, "");
    const ordner = [...teile, "Sicherung"].join("/");
    await OD.ordnerSicher(ordner);
    const zeit = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    await OD.dateiSchreiben(`${ordner}/${name}-vor-nachtrag-${zeit}.json`, JSON.stringify(fern, null, 1), "application/json");
  },
  nachher(daten, info) {
    if (typeof render === "function") render();
    if (typeof exportBald === "function") exportBald();
    if (typeof status === "function") status(`${info.anzahl} Offline-Eingabe${info.anzahl === 1 ? "" : "n"} nachgetragen` + (info.konflikte.length ? ` · ${info.konflikte.length} Kollision${info.konflikte.length === 1 ? "" : "en"} – bitte ansehen` : ""), !!info.konflikte.length);
  },
  fehler() { const p = OFFLINE.offen(); if (p) { S.daten = { ...leer(), ...p.lokal }; S.offline = true; if (typeof render === "function") render(); } },
  async aendern(m) { try { await speichern(m); if (typeof render === "function") render(); return true; } catch (e) { if (typeof fehler === "function") fehler(e); return false; } },
});
function offlineSpeichern(mutator) {
  if (S.nurLesen) throw new Error(NEUERE_DATEN);
  const basis = S.daten;
  const kopie = structuredClone({ ...leer(), ...OFFLINE.ausgang(S.daten) });
  const erg = mutator(kopie);
  if (!OFFLINE.merken(basis, kopie)) throw new Error("Nicht gespeichert: Der Speicher dieses Geräts ist voll. Bitte mit Netz erneut versuchen.");
  S.daten = kopie; S.offline = true;
  if (typeof status === "function") status("Ohne Netz gespeichert – wird beim nächsten Online-Gang eingetragen");
  return erg;
}

// Ändern und speichern; hat das andere Gerät inzwischen gespeichert, neu laden und die Änderung erneut anwenden.
// Ohne Netz: Änderung auf dem Gerät merken und später nachtragen (nachholen.js).
async function speichern(mutator) {
  await frischAbwarten();
  if (OFFLINE.offen()) {
    await OFFLINE.nachholen();                         // erst ältere Offline-Eingaben nachtragen
    if (OFFLINE.offen()) return offlineSpeichern(mutator);
  }
  for (let versuch = 0; versuch < 3; versuch++) {
    if (S.nurLesen) throw new Error(NEUERE_DATEN);
    const kopie = structuredClone(S.daten);
    const erg = mutator(kopie);
    try {
      if (!S.etag) await OD.ordnerSicher(CFG.datei.split("/").slice(0, -1).join("/"));
      else await OD.sichern(CFG.datei, S.text);
      S.etag = await OD.jsonSchreiben(CFG.datei, kopie, S.etag);
      S.daten = kopie;
      S.text = JSON.stringify(kopie, null, 1);
      LS.set("cache", { daten: kopie, zeit: Date.now() });
      exportBald();
      return erg;
    } catch (e) {
      if (NACHHOLEN.istNetzfehler(e)) return offlineSpeichern(mutator);
      if (!(e instanceof Konflikt)) throw e;
      await laden();
      if (S.offline) return offlineSpeichern(mutator);
    }
  }
  throw new Error("Speichern nicht möglich – bitte neu laden.");
}
