# Designregel Rüb-Verwaltung (Verbund)

Gilt für Kalender und Startseite. Real Cash und Scan-Eingang behalten ihre eigenen Regeln (siehe deren DESIGN.md); die Farben unten bedeuten dort nichts anderes.

## Farbe = Person

| Kennzeichen   | dunkel    | hell      | CSS-Variable   |
|---------------|-----------|-----------|----------------|
| Peter         | `#5b9cf5` | `#2f6fd6` | `--p-peter`    |
| Jana          | `#4cc38a` | `#1f8a55` | `--p-jana`     |
| Peter & Jana  | Blau/Grün geteilt | Blau/Grün geteilt | `--p-beide` |
| Kinder        | `#e5b84b` | `#a36f00` | `--p-kinder`   |
| Familie       | `#a78bfa` | `#7a52d6` | `--p-familie`  |
| Geburtstag    | `#ec5fb0` | `#c22f86` | `--p-geb`      |
| ohne Person   | `#8a8884` | `#757575` | `--p-ohne`     |

- Helle Töne erreichen mindestens 3:1 auf weißer Karte (Grafik-Kontrast WCAG 1.4.11).
- **Rot nur für Dringlichkeit** (überfällig, Fehler): `--marke`. Nie als Personenfarbe.
- Die Ausgabedatei `Rüb Cockpit/*.json` trägt im Feld `farbe` den dunklen Hex-Wert; die Anzeige nimmt immer die Variable.

## Kennzeichnung

- **Keine farbigen Seitenstreifen** an Zeilen oder Karten.
- Aufgabe: Rand des Abhaken-Kreises in Personenfarbe; abgehakt füllt er sich in derselben Farbe.
- Termin: Punkt vor der Uhrzeit. Startseite: Symbol vorne in Personenfarbe.
- Farbe steht nie allein: Person, Bereich und ggf. „Geburtstag“ stehen zusätzlich als Etikett.

## Etiketten

- Art-Etikett (Aufgabe, Termin, Zahlung …) nur in gemischten Listen (Tagesliste, Startseite), nicht im Reiter „Aufgaben“.
- Reihenfolge: Art · Geburtstag · Bereich · Person.

## Bedienung

- Tippflächen mindestens 44 × 44 px (Abhaken-Kreis über unsichtbare Erweiterung).
- Abhaken ist sofort wirksam und 6 Sekunden lang mit „Rückgängig“ umkehrbar.
- Hell/dunkel folgt der Systemeinstellung, auch auf der Startseite.
