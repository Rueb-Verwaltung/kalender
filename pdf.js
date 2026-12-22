/* Kalender – kleines PDF ohne Zusatzbibliothek (C157): Text als echter, durchsuchbarer Text, A4, Seitenumbruch, Links.
   Schrift Helvetica (in jedem PDF-Programm vorhanden), Zeichensatz Windows-1252; Pfeile werden umschrieben, Emojis entfallen. */
"use strict";
const PDFBLATT = (() => {
  // Zeichenbreiten 32–255 (Tausendstel der Schriftgröße)
  const BREITE = {
    n: [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,761,556,350,222,556,333,1000,556,556,333,1000,667,333,1000,350,611,350,350,222,222,333,333,350,556,1000,333,1000,500,333,944,350,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500],
    b: [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,761,556,350,278,556,500,1000,556,556,333,1000,667,333,1000,350,611,350,350,278,278,500,500,350,556,1000,333,1000,556,333,944,350,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556],
  };
  const SONDER = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";
  const ERSATZ = { "→": "->", "←": "<-", "⇒": "=>", "✓": "x", "✔": "x", "☐": "[ ]", "☑": "[x]", "≤": "<=", "≥": ">=", "≈": "~", "−": "-", "‐": "-", "‑": "-", "\u202f": " ", "\u2009": " ", "\u00ad": "", "\t": "    " };
  function bytes(text) {
    const aus = [];
    for (const z of String(text ?? "").normalize("NFC")) {
      for (const c of ERSATZ[z] ?? z) {
        const n = c.codePointAt(0), s = SONDER.indexOf(c);
        if ((n >= 32 && n < 127) || (n >= 160 && n < 256)) aus.push(n);
        else if (s >= 0 && n > 255) aus.push(128 + s);
        else if (/\p{L}|\p{N}/u.test(c)) { const g = c.normalize("NFD").charCodeAt(0); aus.push(g >= 32 && g < 127 ? g : 63); }
      }
    }
    return aus;
  }
  const breite = (b, gr, fett) => b.reduce((s, c) => s + BREITE[fett ? "b" : "n"][c - 32], 0) * gr / 1000;
  const hex = (b) => `<${b.map((c) => c.toString(16).padStart(2, "0")).join("")}>`;
  const utf16 = (t) => "<feff" + [...Array(String(t).length).keys()].map((i) => String(t).charCodeAt(i).toString(16).padStart(4, "0")).join("") + ">";
  // Text in Zeilen (als Bytes) umbrechen; überlange Wörter werden getrennt
  function zeilen(text, gr, fett, max) {
    const aus = [];
    for (const absatz of String(text ?? "").replace(/\r\n?/g, "\n").split("\n")) {
      let zeile = [];
      for (const wort of absatz.split(" ")) {
        let w = bytes(wort);
        const mit = zeile.length ? [...zeile, 32, ...w] : w;
        if (breite(mit, gr, fett) <= max) { zeile = mit; continue; }
        if (zeile.length) aus.push(zeile);
        while (breite(w, gr, fett) > max) { let n = 1; while (breite(w.slice(0, n + 1), gr, fett) <= max) n++; aus.push(w.slice(0, n)); w = w.slice(n); }
        zeile = w;
      }
      aus.push(zeile);
    }
    return aus;
  }
  function neu(titel, fuss) {
    const B = 595, H = 842, L = 56, R = 56, OBEN = 60, UNTEN = 64, seiten = [];
    let s, y;
    const seite = () => { s = { t: [], links: [] }; seiten.push(s); y = H - OBEN; };
    const platz = (h) => { if (y - h < UNTEN) seite(); };
    const schreib = (b, x, gr, fett, farbe = "0.1 0.1 0.1") => s.t.push(`BT ${farbe} rg /${fett ? "B" : "N"} ${gr} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td ${hex(b)} Tj ET`);
    seite();
    const p = {
      text(t, { gr = 10.5, fett = false, farbe, x = L, link = "", nach = 0 } = {}) {
        for (const z of zeilen(t, gr, fett, B - R - x)) {
          platz(gr * 1.4); y -= gr * 1.4;
          schreib(z, x, gr, fett, link ? "0.1 0.3 0.7" : farbe);
          if (link && z.length) s.links.push([x, y - 2, x + breite(z, gr, fett), y + gr, link]);
        }
        y -= nach; return p;
      },
      titel(t) { return p.text(t, { gr: 18, fett: true, nach: 6 }); },
      kapitel(t) { platz(60); y -= 12; p.text(t, { gr: 12, fett: true, nach: 1 }); s.t.push(`0.8 G 0.6 w ${L} ${(y - 3).toFixed(1)} m ${B - R} ${(y - 3).toFixed(1)} l S`); y -= 6; return p; },
      feld(name, wert) {
        if (!wert) return p;
        zeilen(wert, 10.5, false, B - R - L - 120).forEach((z, i) => { platz(15); y -= 15; if (!i) schreib(bytes(name), L, 10.5, false, "0.4 0.4 0.4"); schreib(z, L + 120, 10.5, false); });
        return p;
      },
      fertig() {
        const obj = [null, null, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>", "<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>", `<</Title ${utf16(titel)}/Producer ${utf16("Rüb-App")}>>`];
        const kids = [];
        seiten.forEach((q, i) => {
          const f = bytes(`${fuss} · Seite ${i + 1} von ${seiten.length}`);
          const inhalt = [...q.t, `BT 0.45 0.45 0.45 rg /N 8 Tf ${L} 36 Td ${hex(f)} Tj ET`].join("\n");
          obj.push(`<</Length ${inhalt.length}>>\nstream\n${inhalt}\nendstream`);
          const c = obj.length;
          const an = q.links.map(([a, b, d, e, u]) => `<</Type/Annot/Subtype/Link/Border[0 0 0]/Rect[${[a, b, d, e].map((n) => n.toFixed(1)).join(" ")}]/A<</S/URI/URI ${hex([...new TextEncoder().encode(u)])}>>>>`).join("");
          obj.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${B} ${H}]/Resources<</Font<</N 3 0 R/B 4 0 R>>>>/Contents ${c} 0 R/Annots[${an}]>>`);
          kids.push(`${obj.length} 0 R`);
        });
        obj[0] = "<</Type/Catalog/Pages 2 0 R/Lang(de-DE)/ViewerPreferences<</DisplayDocTitle true>>>>";
        obj[1] = `<</Type/Pages/Count ${kids.length}/Kids[${kids.join(" ")}]>>`;
        let aus = "%PDF-1.4\n"; const ab = [];
        obj.forEach((o, i) => { ab.push(aus.length); aus += `${i + 1} 0 obj\n${o}\nendobj\n`; });
        const x = aus.length;
        aus += `xref\n0 ${obj.length + 1}\n0000000000 65535 f \n${ab.map((n) => String(n).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<</Size ${obj.length + 1}/Root 1 0 R/Info 5 0 R>>\nstartxref\n${x}\n%%EOF\n`;
        return new Blob([aus], { type: "application/pdf" });   // nur ASCII, daher stimmen die Byte-Adressen
      },
    };
    return p;
  }
  return { neu };
})();
