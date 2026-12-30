/* Offline-Eingaben nachholen – dieselbe Datei in Real Cash, Kalender und Familie (ein Test prüft die Gleichheit).
   Ohne Netz wird jede Änderung auf dem Gerät gemerkt (localStorage): Ausgangsstand + eigener Stand.
   Beim nächsten Online-Gang: frischen Stand aus OneDrive laden, die drei Stände zusammenführen, mit If-Match schreiben.
   Kein Datenverlust:
   – Der Merkzettel wird erst gelöscht, wenn OneDrive das Speichern bestätigt hat.
   – Kann der Merkzettel nicht geschrieben werden (Gerätespeicher voll), meldet die App „nicht gespeichert“.
   – Kollision (dasselbe Feld offline und auf einem anderen Gerät geändert): die Offline-Eingabe gilt,
     der Stand des anderen Geräts wird vorher als Sicherungsdatei abgelegt, und die App zeigt jede Kollision an –
     mit Knopf, um stattdessen den Wert des anderen Geräts zu übernehmen. Der Hinweis bleibt, bis er bestätigt ist. */
(function () {
  "use strict";
  const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const istObj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
  const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const mitIds = (...l) => l.every((a) => a.every((e) => istObj(e) && e.id != null && e.id !== ""));
  const einfach = (...l) => l.every((a) => a.every((e) => e === null || typeof e !== "object"));
  const NAMEN = ["name", "titel", "text", "bezeichnung", "betreff", "art"];
  const nennen = (e) => { if (!istObj(e)) return ""; for (const k of NAMEN) if (typeof e[k] === "string" && e[k]) return e[k]; return String(e.id); };

  /* ---------- Drei-Wege-Zusammenführung: b = Ausgangsstand, l = Offline-Stand, f = Stand in OneDrive ---------- */
  function zusammen(b, l, f, pfad, konf) {
    if (gleich(l, f)) return f;
    if (b !== undefined && gleich(l, b)) return f;   // nur das andere Gerät hat geändert
    if (b !== undefined && gleich(f, b)) return l;   // nur offline geändert
    if (istObj(l) && istObj(f)) return objekt(istObj(b) ? b : {}, l, f, pfad, konf);
    if (Array.isArray(l) && Array.isArray(f)) {
      const bb = Array.isArray(b) ? b : [];
      if (mitIds(bb, l, f)) return liste(bb, l, f, pfad, konf);
      if (einfach(bb, l, f)) return menge(bb, l, f);
    }
    konf.push({ pfad, lokal: l, fern: f, gilt: "lokal" });
    return l;
  }
  function objekt(b, l, f, pfad, konf) {
    const out = {};
    for (const k of new Set([...Object.keys(f), ...Object.keys(l)])) {
      const p = [...pfad, { k }], inL = hat(l, k), inF = hat(f, k), inB = hat(b, k);
      if (inL && inF) out[k] = zusammen(inB ? b[k] : undefined, l[k], f[k], p, konf);
      else if (inL) {   // im OneDrive fehlt das Feld
        if (!inB) out[k] = l[k];
        else if (!gleich(l[k], b[k])) { out[k] = l[k]; konf.push({ pfad: p, lokal: l[k], fernWeg: true, gilt: "lokal" }); }
      } else {          // offline fehlt das Feld
        if (!inB) out[k] = f[k];
        else if (!gleich(f[k], b[k])) { out[k] = f[k]; konf.push({ pfad: p, lokalWeg: true, fern: f[k], gilt: "fern" }); }
      }
    }
    return out;
  }
  function liste(b, l, f, pfad, konf) {
    const id = (e) => String(e.id);
    const mb = new Map(b.map((e) => [id(e), e])), ml = new Map(l.map((e) => [id(e), e])), mf = new Map(f.map((e) => [id(e), e]));
    const out = [];
    for (const e of f) {
      const k = id(e), p = [...pfad, { id: k, n: nennen(ml.get(k) || e) }];
      if (ml.has(k)) out.push(zusammen(mb.get(k), ml.get(k), e, p, konf));
      else if (!mb.has(k)) out.push(e);                                   // neu vom anderen Gerät
      else if (!gleich(mb.get(k), e)) { out.push(e); konf.push({ pfad: p, lokalWeg: true, fern: e, gilt: "fern" }); }  // offline gelöscht, anderswo geändert: bleibt
    }
    l.forEach((e, i) => {
      const k = id(e);
      if (mf.has(k)) return;
      const p = [...pfad, { id: k, n: nennen(e) }];
      if (mb.has(k)) {                                                     // auf dem anderen Gerät gelöscht
        if (gleich(mb.get(k), e)) return;
        konf.push({ pfad: p, lokal: e, fernWeg: true, gilt: "lokal" });
      }
      let pos = 0;                                                        // hinter den Vorgänger der Offline-Liste
      for (let j = i - 1; j >= 0; j--) { const x = out.findIndex((o) => id(o) === id(l[j])); if (x >= 0) { pos = x + 1; break; } }
      out.splice(pos, 0, e);
    });
    return out;
  }
  function menge(b, l, f) {
    const s = (x) => JSON.stringify(x);
    const weg = new Set(b.filter((x) => !l.some((y) => s(y) === s(x))).map(s));
    const out = f.filter((x) => !weg.has(s(x)));
    for (const x of l) if (!b.some((y) => s(y) === s(x)) && !out.some((y) => s(y) === s(x))) out.push(x);
    return out;
  }
  // Wert an einem Pfad setzen oder (weg = true) entfernen – für „Wert des anderen Geräts übernehmen“
  function setzen(daten, pfad, wert, weg) {
    let o = daten;
    for (let i = 0; i < pfad.length; i++) {
      const s = pfad[i], letzt = i === pfad.length - 1;
      if (s.id != null) {
        if (!Array.isArray(o)) return false;
        const x = o.findIndex((e) => istObj(e) && String(e.id) === s.id);
        if (letzt) { if (weg) { if (x >= 0) o.splice(x, 1); } else if (x >= 0) o[x] = wert; else o.push(wert); return true; }
        if (x < 0) return false;
        o = o[x];
      } else {
        if (!istObj(o)) return false;
        if (letzt) { if (weg) delete o[s.k]; else o[s.k] = wert; return true; }
        if (!istObj(o[s.k]) && !Array.isArray(o[s.k])) return false;
        o = o[s.k];
      }
    }
    return false;
  }
  // „Mieteinnahme Wohnung A · Betrag“: Sammlungsname vor einem Eintrag weglassen, Feldnamen groß
  const gross = (k) => String(k).charAt(0).toUpperCase() + String(k).slice(1);
  const lesbar = (pfad) => pfad.filter((s, i) => !(s.k != null && pfad[i + 1]?.id != null)).map((s) => (s.id != null ? s.n || s.id : gross(s.k))).join(" · ") || "Gesamte Datei";
  const zeigen = (v, weg) => { if (weg) return "gelöscht"; if (v === undefined || v === null || v === "") return "leer"; const t = typeof v === "object" ? (nennen(v) && istObj(v) ? nennen(v) + " (Eintrag)" : JSON.stringify(v)) : String(v); return t.length > 90 ? t.slice(0, 88) + " …" : t; };

  // Netzfehler: fetch wirft TypeError („Failed to fetch“ / „Load failed“), oder das Gerät meldet offline
  function istNetzfehler(e) {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
    return e instanceof TypeError && /fetch|network|load failed|netzwerk/i.test(String(e.message || ""));
  }

  /* ---------- Merkzettel je Modul ----------
     o.schluessel  localStorage-Schlüssel, z. B. "rc.offline"
     o.lesen()     → { daten, etag }   frischer Stand aus OneDrive
     o.schreiben(daten, etag)           wirft bei 412 einen Fehler, den o.istKonflikt(e) erkennt
     o.sichern(fernDaten)               legt den Stand des anderen Geräts als Datei ab (nur bei Kollision)
     o.nachher(daten, info)             Anzeige aktualisieren
     o.aendern(mutator)                 normales Speichern des Moduls (für „Wert übernehmen“) */
  function neu(o) {
    const K = o.schluessel, KK = o.schluessel + "-kollision";
    const lies = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
    let lauf = null;
    const api = {
      istNetzfehler,
      get laeuft() { return !!lauf; },
      offen() { return lies(K); },
      anzahl() { return lies(K)?.anzahl || 0; },
      // Ausgangspunkt für die nächste Offline-Änderung: der bisherige Offline-Stand, sonst der aktuelle Stand
      ausgang(aktuell) { const p = lies(K); return p ? p.lokal : aktuell; },
      merken(basis, lokal) {
        const alt = lies(K), jetzt = Date.now();
        const m = { basis: alt ? alt.basis : basis, lokal, anzahl: (alt?.anzahl || 0) + 1, seit: alt?.seit || jetzt, zuletzt: jetzt };
        try { localStorage.setItem(K, JSON.stringify(m)); } catch { return false; }
        return gleich(lies(K)?.zuletzt, jetzt);
      },
      nachholen() {
        if (lauf) return lauf;
        if (!lies(K) || (typeof navigator !== "undefined" && navigator.onLine === false)) return Promise.resolve(null);
        lauf = (async () => {
          try {
            for (let v = 0; v < 4; v++) {
              const p = lies(K);
              if (!p) return null;
              const fern = await o.lesen();
              const konf = [];
              const daten = zusammen(p.basis, p.lokal, fern.daten, [], konf);
              if (konf.length && o.sichern) await o.sichern(fern.daten);
              try { await o.schreiben(daten, fern.etag); }
              catch (e) { if (o.istKonflikt && o.istKonflikt(e)) continue; throw e; }
              const jetzt = lies(K);
              if (jetzt && jetzt.zuletzt !== p.zuletzt) {
                // Während des Nachtragens kam eine weitere Offline-Eingabe dazu: auf den neuen Stand umsetzen
                localStorage.setItem(K, JSON.stringify({ ...jetzt, basis: daten, lokal: zusammen(p.lokal, jetzt.lokal, daten, [], []), anzahl: jetzt.anzahl - p.anzahl }));
              } else localStorage.removeItem(K);
              if (konf.length) {
                const alt = lies(KK) || [];
                try { localStorage.setItem(KK, JSON.stringify([...alt, ...konf.map((k) => ({ ...k, zeit: Date.now() }))])); } catch {}
              }
              if (o.nachher) o.nachher(daten, { anzahl: p.anzahl, konflikte: konf });
              if (konf.length) api.kollisionenZeigen();
              return { anzahl: p.anzahl, konflikte: konf };
            }
            return null;
          } catch (e) {
            if (!istNetzfehler(e)) console.warn("Nachtragen", e);
            if (o.fehler) o.fehler(e);
            return null;
          } finally { lauf = null; }
        })();
        return lauf;
      },
      // Online-Gang erkennen: Ereignis „online“, Rückkehr in die App, alle 30 s solange etwas wartet
      beobachten() {
        const los = () => { if (lies(K)) api.nachholen(); };
        addEventListener("online", los);
        document.addEventListener("visibilitychange", () => { if (!document.hidden) los(); });
        setInterval(los, 30000);
        if (lies(KK)?.length) setTimeout(() => api.kollisionenZeigen(), 600);
      },
      kollisionen() { return lies(KK) || []; },
      kollisionenZeigen() {
        const liste = lies(KK) || [];
        let dlg = document.getElementById("nh-dlg");
        if (!liste.length) { if (dlg?.open) dlg.close(); return; }
        if (!dlg) { dlg = document.createElement("dialog"); dlg.id = "nh-dlg"; dlg.className = "blatt"; document.body.appendChild(dlg); }
        const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
        dlg.innerHTML = `<div class="blatt-kopf" style="padding:16px 16px 0"><h2 style="margin:0 0 6px">Kollision beim Nachtragen</h2>
          <p style="margin:0;color:var(--text-2)">Diese Felder wurden offline auf diesem Gerät und zugleich auf einem anderen Gerät geändert. Es gilt der markierte Wert. Der andere Stand liegt zusätzlich als Sicherungsdatei im OneDrive. Es ist nichts verloren.</p></div>
          <div style="padding:12px 16px;overflow:auto">${liste.map((k, i) => `
            <div style="border:1px solid var(--linie);border-radius:var(--r-klein);padding:10px 12px;margin-bottom:10px">
              <div style="font-weight:600;margin-bottom:6px">${esc(lesbar(k.pfad))}</div>
              <div>${k.gilt === "lokal" ? "✓ " : ""}Ihre Offline-Eingabe: <b>${esc(zeigen(k.lokal, k.lokalWeg))}</b></div>
              <div>${k.gilt === "fern" ? "✓ " : ""}Anderes Gerät: <b>${esc(zeigen(k.fern, k.fernWeg))}</b></div>
              <button class="knopf" data-nh="${i}" style="margin-top:8px">${k.gilt === "lokal" ? "Wert des anderen Geräts übernehmen" : "Doch meine Offline-Eingabe übernehmen"}</button>
            </div>`).join("")}</div>
          <div style="padding:0 16px 16px"><button class="knopf primaer" data-nh-ok style="width:100%">Passt so</button></div>`;
        dlg.querySelector("[data-nh-ok]").onclick = () => { localStorage.removeItem(KK); dlg.close(); };
        dlg.querySelectorAll("[data-nh]").forEach((b) => b.onclick = async () => {
          const k = liste[+b.dataset.nh];
          const andere = k.gilt === "lokal" ? { wert: k.fern, weg: k.fernWeg } : { wert: k.lokal, weg: k.lokalWeg };
          b.disabled = true;
          const ok = await o.aendern((d) => { setzen(d, k.pfad, andere.wert === undefined ? undefined : JSON.parse(JSON.stringify(andere.wert)), andere.weg); });
          if (ok === false) { b.disabled = false; return; }
          const rest = (lies(KK) || []).filter((x) => !gleich(x.pfad, k.pfad));
          if (rest.length) localStorage.setItem(KK, JSON.stringify(rest)); else localStorage.removeItem(KK);
          api.kollisionenZeigen();
        });
        if (!dlg.open) dlg.showModal();
      },
    };
    return api;
  }
  window.NACHHOLEN = { neu, zusammen, setzen, istNetzfehler, lesbar };

  /* ---------- Datenwächter (Livebetrieb) ----------
     Letzte Prüfung direkt vor jedem Schreiben ins OneDrive: Sieht die neue Fassung so aus, als hätte ein
     Programmfehler Daten verloren, wird NICHT gespeichert. Die Datei im OneDrive bleibt unverändert,
     der Versuch wird auf dem Gerät aufgehoben (localStorage „rb.gestoppt“).
     Gestoppt wird bei: Bereich der Datei fehlt · Liste mit mind. 3 Einträgen ist plötzlich leer ·
     insgesamt fehlen mehr als 25 Einträge und mehr als die Hälfte · Datei schrumpft auf unter ein Drittel.
     Gewollte Großlöschung: DATENWAECHTER.erlauben(() => speichern(...)). */
  const zaehle = (x) => Array.isArray(x) ? x.reduce((n, y) => n + 1 + zaehle(y), 0)
    : x && typeof x === "object" ? Object.values(x).reduce((n, y) => n + zaehle(y), 0) : 0;
  const leerWert = (v) => v == null || v === "" || (Array.isArray(v) && !v.length) || (typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length);
  let freigabe = 0;
  function pruefen(alt, neu) {
    if (!alt || typeof alt !== "object" || freigabe > 0) return [];
    const g = [];
    if (!neu || typeof neu !== "object") return ["Die neue Fassung ist leer oder kaputt."];
    for (const [k, v] of Object.entries(alt)) {
      if (!(k in neu) && !leerWert(v)) g.push(`Bereich „${k}“ fehlt.`);
      else if (Array.isArray(v) && v.length >= 3 && Array.isArray(neu[k]) && !neu[k].length) g.push(`„${k}“ wäre leer (vorher ${v.length}).`);
    }
    const a = zaehle(alt), n = zaehle(neu);
    if (a - n > 25 && n < a / 2) g.push(`Es fehlten ${a - n} von ${a} Einträgen.`);
    const la = JSON.stringify(alt).length, ln = JSON.stringify(neu).length;
    if (la > 2000 && ln < la / 3) g.push(`Die Datei wäre auf ${Math.round(ln / la * 100)} % geschrumpft.`);
    return g;
  }
  function schuetzen(alt, neu, datei) {
    const g = pruefen(alt, neu);
    if (!g.length) return;
    try { localStorage.setItem("rb.gestoppt", JSON.stringify({ zeit: new Date().toISOString(), datei: datei || "", gruende: g, neu })); } catch (e) {}
    const f = new Error("Schutz: Nicht gespeichert – sah nach Datenverlust aus (" + g.join(" ") + ") Ihre Daten im OneDrive sind unverändert. Bitte App neu laden; bleibt es, Claude Bescheid geben.");
    f.datenwaechter = g;
    throw f;
  }
  async function erlauben(fn) { freigabe++; try { return await fn(); } finally { freigabe--; } }
  window.DATENWAECHTER = { pruefen, schuetzen, erlauben, zaehle };

  /* ---------- Tagessicherung: Ausfall melden (C245) ----------
     Fehlt die Sicherung des Tages, wird trotzdem gespeichert, aber der Nutzer erfährt es.
     fehlt() merkt den Ausfall, gespeichert() macht daraus einen Hinweis, sobald die Hauptdatei wirklich geschrieben ist
     (ohne Netz schlägt beides fehl, dann gilt die Offline-Meldung).
     Der Hinweis steht im Gerätespeicher und bleibt, bis er bestätigt ist: Er überlebt andere Meldungen und den Neustart und
     erscheint auch auf der Startseite, wenn der Kalender dort unsichtbar speichert. Je Modul höchstens einmal am Tag. */
  const SICH = "rb.sicherungFehlt", sichFehlt = new Set();
  const sichHeute = () => new Date().toLocaleDateString("sv");
  let sichListe = null;   // nur, falls der Gerätespeicher voll ist
  const sichLesen = () => { if (sichListe) return sichListe; try { const x = JSON.parse(localStorage.getItem(SICH)); return istObj(x) ? x : {}; } catch { return {}; } };
  const sichSetzen = (x) => { try { localStorage.setItem(SICH, JSON.stringify(x)); sichListe = null; } catch { sichListe = x; } sichZeigen(); };
  function sichZeigen() {
    if (!document.body) { document.addEventListener("DOMContentLoaded", sichZeigen, { once: true }); return; }
    const offen = Object.entries(sichLesen()).filter(([, x]) => istObj(x) && !x.gesehen);
    let el = document.getElementById("rb-sicherung");
    if (!offen.length) { el?.remove(); return; }
    if (!el) {
      el = document.createElement("div"); el.id = "rb-sicherung"; el.setAttribute("role", "alert");
      el.style.cssText = "position:fixed;left:12px;right:12px;top:calc(env(safe-area-inset-top,0px) + 12px);z-index:60;max-width:520px;margin:0 auto;padding:14px 16px;border-radius:14px;background:#7a1f16;color:#fff;font-size:15px;line-height:1.4;box-shadow:0 6px 24px rgba(0,0,0,.35)";
      el.append(document.createElement("div"));
      const k = document.createElement("button");
      k.type = "button"; k.textContent = "Verstanden";
      k.style.cssText = "display:block;margin:10px 0 0 auto;min-height:44px;padding:0 18px;border:1px solid #fff;border-radius:22px;background:transparent;color:#fff;font:inherit;font-weight:600;cursor:pointer";
      k.onclick = () => { const x = sichLesen(); for (const e of Object.values(x)) if (istObj(e)) e.gesehen = true; sichSetzen(x); };
      el.append(k); document.body.append(el);
    }
    const was = offen.map(([modul, x]) => `${modul}, ${String(x.tag).split("-").reverse().join(".")}`).join("; ");
    el.firstChild.textContent = `Die tägliche Sicherungskopie konnte nicht angelegt werden (${was}). Die Eingaben sind gespeichert. Beim nächsten Speichern wird es erneut versucht. Kommt der Hinweis öfter, bitte Claude Bescheid geben.`;
  }
  window.TAGESSICHERUNG = {
    fehlt(modul, grund) { console.warn("Tagessicherung", modul, grund); sichFehlt.add(modul); },
    // Sicherung von heute ist da: Merker und Hinweis von heute weg; ein unbestätigter Hinweis von früher bleibt
    da(modul) {
      sichFehlt.delete(modul);
      const x = sichLesen();
      if (x[modul]?.tag === sichHeute()) { delete x[modul]; sichSetzen(x); }
    },
    gespeichert(modul) {
      if (!sichFehlt.delete(modul)) return;
      const x = sichLesen();
      if (x[modul]?.tag === sichHeute()) return;
      x[modul] = { tag: sichHeute() }; sichSetzen(x);
    },
  };
  if (typeof document !== "undefined") {   // die Tests laden die Datei auch ohne Browser
    addEventListener("storage", (e) => { if (e.key === SICH) sichZeigen(); });   // anderes Fenster oder unsichtbarer Kalender
    sichZeigen();
  }
})();
