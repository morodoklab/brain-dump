# Brain Dump: Logo Guidelines (compact)

One or two pages for a small brand. Written for non-designers. More "do"s than "don't"s.

## 1. The logo

- **Idea**: Settled Wave. The voice goes in wavy and settles into one steady line: speech in, a calm note out.
- **Primary lockup**: Wave Coral symbol + Ink wordmark on white or Paper (horizontal; stacked for square spaces).
- **Versions**: horizontal (primary) · stacked · symbol-only · wordmark-only · small-size cut (favicons, 16–48 px)
- **Files**:
  - `masters/` SVG masters (source of truth)
  - `variants/` one-colour black, white, coral, square, favicon, app-icon SVGs + 512/1024 PNGs
  - `web/` favicon.ico, PNG icons, `site.webmanifest`, `head-snippet.html`
  - `print/brain-dump-logo-sheet.pdf` logo sheet for printers
  - `board/` presentation deck (HTML + slide PNGs)

## 2. Clear space

Keep a clear zone of **1 × the wave line thickness** around the logo on every side. That unit is an element of the mark,
so it scales with the logo; never use a fixed distance.

| Master | Wave line thickness (the clear-space unit) |
|---|---|
| Symbol (256 × 256) | 36 units (14% of the canvas) |
| Horizontal lockup (1457 × 256) | 49 units (19% of the height, 3.4% of the width) |
| Stacked lockup (937 × 431) | 56 units (13% of the height) |
| Wordmark (1396 × 272) | 30 units (the stem width, 11% of the height) |

## 3. Minimum size

| Version | Screen | Print |
|---|---|---|
| Horizontal lockup | 140 px wide | 36 mm wide |
| Stacked lockup | 96 px wide | 24 mm wide |
| Wordmark only | 100 px wide | 26 mm wide |
| Symbol, full wave | 24 px | 10 mm wide |
| Symbol, small-size cut | 16 px (use `*-favicon.svg`) | 7 mm wide |

Below 48 px use the small-size cut (fewer waves), never the full wave.

## 4. Colour

| Name | HEX | RGB | CMYK (approx.) | Pantone (approx.) | Use |
|---|---|---|---|---|---|
| Wave Coral | #F2572B | 242 87 43 | 0 64 82 5 | 7578 C (verify) | symbol in the primary lockup, app tile, accents |
| Ink | #14110F | 20 17 15 | 0 15 25 92 | Black 6 C (verify) | wordmark, one-colour logo, body text |
| Deep Tide | #103B3A | 16 59 58 | 73 0 2 77 | 5463 C (verify) | dark surfaces behind the white logo |
| Paper | #FAF5EE | 250 245 238 | 0 2 5 2 | none | light page / site background |
| White | #FFFFFF | 255 255 255 | 0 0 0 0 | none | reversed logo on dark and on Coral |

Pantone matches are approximations; verify with a physical guide before print.

**Approved logo / background pairs**

- Colour lockup (Coral + Ink) on white or Paper.
- One-colour Ink lockup on white or Paper (18.8 : 1).
- All-white lockup or symbol on Deep Tide (12.0 : 1) or Ink (18.8 : 1); use the thinned white master
  `variants/brain-dump-symbol-reversed-white.svg` for the symbol on dark.
- White symbol on Wave Coral (3.4 : 1): app tiles and icons only.
- One-colour Coral logo on white (3.4 : 1): large use only. Do not set small text in Wave Coral on white; use Ink.

## 5. Typography

- **Wordmark**: custom drawn artwork. Never retype it in a font or rebuild it from letters.
- **Headlines**: Kantumruy Pro SemiBold or Bold (SIL Open Font License; covers Latin and Khmer).
- **Body / UI**: Ubuntu Regular and Medium (Ubuntu Font Licence), or the system sans stack
  (`system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`).
- At most these two families. The round-1 placeholder face (URW Gothic) is not part of the kit.
- If a Khmer wordmark is needed later, pair it with Kantumruy Pro and keep the round, single-weight feel.

## 6. Don'ts

- Don't stretch, squash, rotate or tilt the logo.
- Don't recolour outside the palette; don't add gradients, shadows, outlines, glows or effects.
- Don't rearrange or resize the parts of a lockup; use the supplied files.
- Don't use the full wave below 48 px; don't draw the symbol by hand from the wordmark's letters.
- Don't place the logo on busy photos or patterns without a solid tile or container behind it.
- Don't put small text in Wave Coral on white.
- Don't recreate the wordmark by typing it in a font.

## 7. Contact

Questions about usage: project maintainer. Master files: `logo/kit/masters/`.
