/* Kalender – E-Mail-Datei (.eml) zerlegen (C207), alles auf dem Gerät, ohne Bibliothek.
     EML.lesen(bytes) → { betreff, von, an, cc, datum, teile: [{ html } | { text }], anlagen: [{ name, typ, cid, bytes() }] }
     EML.seite(mail)  → { html, netzbilder } fertige, abgeschottete Seite für <iframe sandbox srcdoc>
   Kann: verschachtelte multipart, base64, quoted-printable, Zeichensätze, Kopfzeilen nach RFC 2047, Dateinamen nach RFC 2231. */
"use strict";
const EML = (() => {
  // Rohdaten als Zeichenkette mit einem Zeichen je Byte; so bleiben die Bytes unverändert, bis der Zeichensatz bekannt ist
  const roh = (b) => { let s = ""; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return s; };
  const bytes = (s) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
  function text(b, zeichensatz) {
    const z = String(zeichensatz || "").trim().toLowerCase();
    if (z && z !== "us-ascii" && z !== "ascii") try { return new TextDecoder(z).decode(b); } catch {}
    try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { return new TextDecoder("windows-1252").decode(b); }
  }
  function ausBase64(s) {
    s = s.replace(/[^A-Za-z0-9+/]/g, ""); if (s.length % 4 === 1) s = s.slice(0, -1);
    const b = new Uint8Array(Math.floor(s.length * 3 / 4)); let n = 0;
    for (let i = 0; i < s.length; i += 65536) { const t = atob(s.slice(i, i + 65536)); for (let k = 0; k < t.length; k++) b[n++] = t.charCodeAt(k); }
    return b.subarray(0, n);
  }
  const ausQp = (s) => bytes(s.replace(/[ \t]+(?=\r?\n|$)/g, "").replace(/=\r?\n/g, "").replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));
  const prozent = (s) => bytes(s.replace(/%([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));

  // RFC 2047: =?utf-8?B?…?= ; benachbarte Wörter gehören zusammen (auch mitten in einem Umlaut getrennt)
  function wort(s) {
    s = String(s || "").replace(/(\?=)\s+(?==\?)/g, "$1");
    const e = s.replace(/(?:=\?[^?\s]+\?[bq]\?[^?]*\?=)+/gi, (kette) => {
      const l = [];
      for (const m of kette.matchAll(/=\?([^?\s*]+)[^?\s]*\?([bq])\?([^?]*)\?=/gi)) {
        const b = roh(/b/i.test(m[2]) ? ausBase64(m[3]) : ausQp(m[3].replace(/_/g, "=20"))), z = m[1].toLowerCase();
        if (l.length && l[l.length - 1].z === z) l[l.length - 1].b += b; else l.push({ z, b });
      }
      return l.map((x) => "\u0001" + encodeURIComponent(text(bytes(x.b), x.z)) + "\u0002").join("");
    });
    // Rest kann unkodierte Umlaute enthalten (kommt vor, obwohl nicht erlaubt)
    return e.split(/(\u0001[^\u0002]*\u0002)/).map((t) => (t[0] === "\u0001" ? decodeURIComponent(t.slice(1, -1)) : /[\x80-\xff]/.test(t) ? text(bytes(t)) : t)).join("").replace(/[\r\n\t]+/g, " ").trim();
  }
  function trennen(s) {
    const m = /\r?\n\r?\n/.exec(s), k = {};
    // Teil ohne Kopfzeilen: beginnt gleich mit der Leerzeile
    const kopf = /^\r?\n/.test(s) ? "" : m ? s.slice(0, m.index) : s, rumpf = /^\r?\n/.test(s) ? s.replace(/^\r?\n/, "") : m ? s.slice(m.index + m[0].length) : "";
    for (const z of kopf.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) { const i = z.indexOf(":"); if (i > 0) { const n = z.slice(0, i).trim().toLowerCase(); if (!(n in k)) k[n] = z.slice(i + 1).trim(); } }
    return { k, rumpf };
  }
  // „typ; name="…"; filename*0*=utf-8''…“ (RFC 2231: Zeichensatz, Prozentzeichen, mehrere Stücke)
  function werte(zeile) {
    const s = String(zeile || ""), w = {}, stuecke = {};
    const re = /;\s*([^\s=;]+)\s*=\s*(?:"((?:\\.|[^"\\])*)"|([^;]*))/g;
    for (const m of s.matchAll(re)) {
      const v = m[2] !== undefined ? m[2].replace(/\\(.)/g, "$1") : m[3].trim(), n = /^([^*]+)(?:\*(\d+))?(\*)?$/.exec(m[1].toLowerCase());
      if (!n) continue;
      if (n[2] === undefined && !n[3]) { if (!(n[1] in w)) w[n[1]] = v; } else (stuecke[n[1]] ||= []).push({ i: +(n[2] || 0), k: !!n[3], v });
    }
    for (const [n, l] of Object.entries(stuecke)) {
      l.sort((a, b) => a.i - b.i); let z = "";
      const b = l.map((x, i) => { let v = x.v; if (x.k && !i) { const t = /^([^']*)'[^']*'([\s\S]*)$/.exec(v); if (t) { z = t[1]; v = t[2]; } } return x.k ? roh(prozent(v)) : v; }).join("");
      w[n] = text(bytes(b), z); w[n + "\u0000fertig"] = true;
    }
    return { art: s.split(";")[0].trim().toLowerCase(), w, name: (n) => (w[n + "\u0000fertig"] ? w[n] : wort(w[n] || "")) };
  }
  const inhalt = (t) => { const k = (t.k["content-transfer-encoding"] || "").toLowerCase(); return /base64/.test(k) ? ausBase64(t.rumpf) : /quoted/.test(k) ? ausQp(t.rumpf) : bytes(t.rumpf); };
  function abschnitte(s, grenze) {
    const l = []; let ab = -1, i = 0; const g = "--" + grenze;
    while ((i = s.indexOf(g, i)) >= 0) {
      const danach = s.slice(i + g.length, i + g.length + 2);
      if ((i === 0 || s[i - 1] === "\n") && /^(--|[ \t\r\n]|$)/.test(danach)) {
        if (ab >= 0) l.push(s.slice(ab, i).replace(/\r?\n$/, ""));
        if (danach === "--") return l;
        const z = s.indexOf("\n", i); if (z < 0) return l; ab = z + 1;
      }
      i += g.length;
    }
    if (ab >= 0) l.push(s.slice(ab));   // abgeschnittene Mail: zeigen, was da ist
    return l;
  }
  const ENDUNG = { "application/pdf": ".pdf", "image/jpeg": ".jpg", "image/png": ".png", "image/gif": ".gif", "text/plain": ".txt", "text/html": ".html", "text/calendar": ".ics", "message/rfc822": ".eml" };
  function gehen(t, erg, tiefe) {
    const typ = werte(t.k["content-type"] || "text/plain"), lage = werte(t.k["content-disposition"] ? t.k["content-disposition"] : "");
    if (typ.art.startsWith("multipart/") && typ.w.boundary && tiefe < 20) {
      const kinder = abschnitte(t.rumpf, typ.w.boundary).map((s) => { const x = { teile: [], anlagen: [] }; gehen(trennen(s), x, tiefe + 1); return x; });
      for (const x of kinder) erg.anlagen.push(...x.anlagen);
      if (typ.art === "multipart/alternative") { const mit = kinder.filter((x) => x.teile.length); erg.teile.push(...((mit.filter((x) => x.teile.some((y) => y.html !== undefined)).pop() || mit.pop())?.teile || [])); }
      else for (const x of kinder) erg.teile.push(...x.teile);
      return;
    }
    let name = lage.name("filename") || typ.name("name");
    if (lage.art !== "attachment" && !name && (typ.art === "text/plain" || typ.art === "text/html" || !typ.art)) {
      const s = text(inhalt(t), typ.w.charset); erg.teile.push(typ.art === "text/html" ? { html: s } : { text: s }); return;
    }
    if (!name && typ.art === "message/rfc822") name = (wort(trennen(t.rumpf).k.subject) || "Weitergeleitete Mail") + ".eml";
    erg.anlagen.push({ name: name || "Anlage" + (ENDUNG[typ.art] || ""), typ: typ.art, cid: (t.k["content-id"] || "").replace(/^\s*<|>\s*$/g, ""), bytes: () => inhalt(t) });
  }
  function lesen(b) {
    const t = trennen(roh(b)), k = t.k, erg = { teile: [], anlagen: [] };
    if (!k.from && !k.subject && !k["content-type"] && !k.date) throw new Error("Die Datei ist keine lesbare E-Mail.");
    gehen(t, erg, 0);
    const d = new Date(k.date || NaN);
    return { betreff: wort(k.subject), von: wort(k.from), an: wort(k.to), cc: wort(k.cc), datum: isNaN(d) ? wort(k.date) : d.toLocaleString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }), ...erg };
  }

  /* ---------- Anzeige-Seite: keine Skripte, nichts aus dem Netz ---------- */
  const ohneCid = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
  const alsBase64 = (b) => btoa(roh(b));
  const STIL = `html{-webkit-text-size-adjust:100%}body{margin:0;padding:14px 16px 24px;background:#fff;color:#111;font:16px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow-wrap:break-word}
    *{max-width:100%!important;min-width:0!important;box-sizing:border-box}img{height:auto!important}td,th{white-space:normal!important}pre,.nur-text{white-space:pre-wrap!important;overflow-wrap:anywhere}`;
  // CSP als erstes im Kopf; der Rahmen selbst hat zusätzlich sandbox ohne allow-scripts und ohne allow-same-origin
  const CSP = "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'";
  // Zweites Netz neben der CSP: Adressen in Stilangaben gar nicht erst mitgeben
  const stilOhneNetz = (s) => s.replace(/@import[^;]*;?/gi, "").replace(/url\(\s*(?!['"]?data:)[^)]*\)/gi, "none");
  function seite(mail) {
    const benutzt = new Set(); let netzbilder = 0;
    const saeubern = (html) => {
      const doc = new DOMParser().parseFromString(html, "text/html");
      doc.querySelectorAll("script,noscript,iframe,frame,frameset,object,embed,applet,link,meta,base,form>input,button,select,textarea,video,audio,source,track,svg,math,template").forEach((e) => e.remove());
      doc.querySelectorAll("*").forEach((e) => {
        for (const a of [...e.attributes]) if (/^on|^(srcset|background|action|formaction|ping|poster|srcdoc|target|autofocus)$/i.test(a.name) || /:/.test(a.name)) e.removeAttribute(a.name);
        if (e.hasAttribute("style")) e.setAttribute("style", stilOhneNetz(e.getAttribute("style")));
        if (e.tagName === "STYLE") e.textContent = stilOhneNetz(e.textContent);
        const href = e.getAttribute("href");
        if (href !== null) {
          if (/^(https?:|mailto:|tel:)/i.test(href.trim())) { e.setAttribute("target", "_blank"); e.setAttribute("rel", "noopener noreferrer"); } else e.removeAttribute("href");
        }
        if (e.tagName !== "IMG") return e.removeAttribute("src");
        const src = (e.getAttribute("src") || "").trim();
        if (/^cid:/i.test(src)) {
          const c = ohneCid(src.slice(4)), a = mail.anlagen.find((x) => x.cid && x.cid.toLowerCase() === c.toLowerCase());
          if (a && /^image\/[\w.+-]+$/.test(a.typ)) { e.setAttribute("src", `data:${a.typ};base64,${alsBase64(a.bytes())}`); benutzt.add(a); } else e.removeAttribute("src");
        } else if (!/^data:image\//i.test(src)) { e.removeAttribute("src"); if (/^(https?:)?\/\//i.test(src)) netzbilder++; }
      });
      return [...doc.querySelectorAll("style")].filter((x) => !doc.body.contains(x)).map((x) => x.outerHTML).join("") + `<div style="${esc(doc.body.getAttribute("style") || "")}">${doc.body.innerHTML}</div>`;
    };
    const inhalt = mail.teile.map((t) => (t.html !== undefined ? saeubern(t.html) : `<div class="nur-text">${esc(t.text)}</div>`)).join("");
    return { netzbilder, benutzt, html: `<!doctype html><html lang="de"><head><meta http-equiv="Content-Security-Policy" content="${CSP}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"></head><body>${inhalt || "<p>(Kein Text)</p>"}<style>${STIL}</style></body></html>` };
  }
  return { lesen, seite, text };
})();
