/* Kalender – Mindestbestand und Kontostand laut Plan aus Real Cash (C193).
   Nur lesen: Real Cash rechnet und legt die Tageswerte in „Rüb Cockpit/realcash.json“ (Feld kontoTage) ab.
   Der letzte Stand bleibt auf dem Gerät. Ohne Werte zeigt der Kalender nichts an; Fehler stören ihn nicht. */
"use strict";

const KONTO = {
  async laden() {
    try {
      const j = await OD.jsonLesen(CFG.realcash), k = j?.daten?.kontoTage;
      if (!k || !/^\d{4}-\d{2}-\d{2}$/.test(k.ab || "") || !Array.isArray(k.werte)) return false;
      const alt = JSON.stringify(LS.get("kontoTage", null)), neu = { konto: String(k.konto || ""), ab: k.ab, werte: k.werte };
      if (JSON.stringify(neu) === alt) return false;
      LS.set("kontoTage", neu);
      return true;
    } catch (e) { console.warn("Kontostand", e); return false; }
  },
  // Im Hintergrund holen; neu zeichnen nur, wenn sich etwas geändert hat und niemand gerade tippt
  bald() {
    this.laden().then((neu) => {
      if (neu && S.daten && aktuellerBereich() === "kalender" && !blattOffen() && document.activeElement?.id !== "f-suche") render();
    });
  },
  am(tag) {
    const k = LS.get("kontoTage", null);
    if (!k || tag < k.ab) return null;
    const w = k.werte[Math.round((zuDatum(tag) - zuDatum(k.ab)) / 864e5)];
    return Array.isArray(w) && w.every(Number.isFinite) ? { konto: k.konto, mindestens: w[0], stand: w[1], monat: w[2], jahr: w[3] } : null;
  },
  euro(n) { return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(n).replace("-", "−"); },
  // Neben „Dezember 2026“: Sollbeträge des gewählten Tages (C199). Liegt er nicht im gezeigten Monat, bleibt der Platz leer.
  // Gesamt = Kontostand laut Plan, Jahr und Monat = Anteile am Mindestbestand; die Reserve des Plans steckt nur in Gesamt.
  kopf(tag, monat) {
    const k = tag.slice(0, 7) === monat ? this.am(tag) : null;
    if (!k || k.monat === undefined || k.jahr === undefined) return "";
    return `<a class="k-soll num" href="../realcash/#kalender" aria-label="Soll am ${datumDe(tag)}: Kontostand laut Plan ${this.euro(k.stand)}, Jahresausgaben ${this.euro(k.jahr)}, Monatsausgaben ${this.euro(k.monat)}">${
      [["Gesamt", k.stand], ["Jahr", k.jahr], ["Monat", k.monat]].map(([t, n]) => `<span><i>${t}</i><b>${this.euro(n)}</b></span>`).join("")}</a>`;
  },
  // Monatsansicht: eine Karte zum gewählten Tag, Tipp öffnet Real Cash
  karte(tag) {
    const k = this.am(tag);
    if (!k) return "";
    return `<a class="karte k-konto num" href="../realcash/#kalender">
    <span><span class="k-konto-text">Mindestens nötig</span><b>${this.euro(k.mindestens)}</b></span>
    <span><span class="k-konto-text">Kontostand laut Plan</span><b class="${k.stand < k.mindestens ? "k-konto-unter" : ""}">${this.euro(k.stand)}</b></span>
  </a>`;
  },
  // Wochenansicht: eine Zeile je Tag
  zeile(tag) {
    const k = this.am(tag);
    return k ? `<p class="k-konto-zeile num">Mindestens ${this.euro(k.mindestens)} · laut Plan <span class="${k.stand < k.mindestens ? "k-konto-unter" : ""}">${this.euro(k.stand)}</span></p>` : "";
  },
};
