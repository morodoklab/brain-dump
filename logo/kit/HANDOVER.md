# Brain Dump: Logo Kit Handover

**Date:** 2026-12-25 · **Direction:** C, Settled Wave (chosen from the round-1 concept sheet)
**Working folder:** `/home/kimhor/Projects/brain-dump/logo/`

## What is in the kit

```
logo/kit/
  masters/    brain-dump-symbol.svg            full wave, filled outline, Ink
              brain-dump-symbol-small.svg      small-size cut (fewer waves), Ink
              brain-dump-symbol-reversed.svg   white, thinned ~4% for dark surfaces
              brain-dump-wordmark.svg          custom drawn lowercase wordmark, Ink
              brain-dump-horizontal.svg        primary lockup: Coral symbol + Ink wordmark
              brain-dump-stacked.svg           stacked lockup: Coral symbol over Ink wordmark
  variants/   *-black / *-white / *-mono-f2572b for symbol, horizontal, stacked, wordmark
              brain-dump-symbol-square.svg     mark centred for avatars (512/1024 PNG)
              brain-dump-symbol-favicon.svg    tight square favicon drawing (512/1024 PNG)
              brain-dump-symbol-app-icon.svg   white small cut on Wave Coral tile (512/1024 PNG)
              brain-dump-symbol-reversed-white.svg
  web/        favicon.ico, favicon-16/32/48.png, favicon.svg, apple-touch-icon.png,
              icon-192.png, icon-512.png, maskable-512.png, site.webmanifest, head-snippet.html
  print/      brain-dump-logo-sheet.pdf        one-page A4 landscape logo sheet (vector)
              logo-sheet.html                  source of the PDF
  board/      presentation.html + slides/slide-01..05.png (final board with mockups)
  guidelines.md        one-page usage guide
  HANDOVER.md          this file
```

The round-1 concepts, iteration renders and generator scripts were working files and are not kept in the
project. The kit folder is self-contained.

## Design rationale

**Symbol.** The centreline is a damped sine wave: it starts wavy and flat-lines into a straight stroke, "voice
in, calm note out". It is drawn as the union of round-capped discs swept along that centreline (a round-capped,
round-joined stroke) and written as a single fill-only outline, so there are no strokes left in the master. The
full symbol is 208 units wide, 36 units thick (the wave's line), 52 anchors, in a 256 viewBox. The small-size cut
(40 units thick, fewer waves) keeps the idea at 16-48 px.

**Colour.** Wave Coral `#F2572B` is warm, optimistic and out of the blue/purple default of voice and AI apps; Ink
`#14110F` is a warm near-black; Deep Tide `#103B3A` is the dark "calm" surface; Paper `#FAF5EE` is the light
surface. White on Coral is 3.4 : 1 (passes the 3 : 1 logotype threshold); Ink on Coral is 5.5 : 1. The logo works
one-colour (Ink, Coral, white) and in greyscale.

**Wordmark.** Custom lowercase "brain dump" built on the symbol's round language: x-height 132, weight 30,
bowls of outer radius 70 with 40 counters, capsule stems, circular-arc arches, round terminals. Every letter is a
closed filled path; no fonts are used in any master. Spacing is per-pair optical (24-34 units, word space 78).
The same rules (x-height 132, weight 30, bowls of radius 70, arcs for arches) can be reused to draw other
words if needed.

**Lockups.** Horizontal: symbol ink height 150, wordmark scale 0.78, gap 43 (0.42 × x-height); stacked: symbol
ink height 169, wordmark scale 0.64, gap 44. All transforms are baked into path coordinates.

## Test results

- `svg_audit.py`: symbol 99, small cut 99, reversed 99, wordmark 99, horizontal 98, stacked 99; exported
  app-icon, favicon, square and white variants 98-100. Only INFO notes (wide marks supply a stacked lockup and a
  symbol; the symbol sits in a wide 256 box on purpose so all variants share one canvas).
- Size ladder: symbol reads at 16 px with the small cut; wordmark lockups hold at their minimum sizes;
  horizontal/stacked read at 64 px high in the board mockups.
- One colour (Ink), reversed white on Deep Tide and Ink, Coral tile: all pass; monochrome and greyscale do not
  rely on hue.
- Mirror and 180-degree views checked: no accidental readings. Blur/silhouette test: the wave shape survives.
- Shelf test against 6 library exemplars: no resemblance; checked the library for wave/subject marks before
  drawing.
- Print PDF: 1 page, A4 landscape, 841.9 x 595.0 pt, vector artwork (Chrome print).
- Contrast: white/Coral 3.40 : 1, Ink/Coral 5.53 : 1, white/Deep Tide 12.01 : 1, white/Ink 18.80 : 1.

## Open items / what the user still needs to do

1. **Trademark**: no clearance is implied. Run a trademark-database search and a reverse-image search before
   launch/publishing.
2. **Pantone/CMYK**: the CMYK and Pantone values in `guidelines.md` are approximations. Proof Wave Coral on a
   physical colour guide; the PDF uses RGB, so ask the printer to match to Pantone 7578 C (or a proofed equivalent)
   for spot-colour work.
3. **Favicon**: `web/favicon.svg` is the transparent black wave (small cut); browser tabs on dark themes may
   prefer the white version, and the Coral tile (`icon-192.png`) gives stronger presence if wanted as the tab
   icon. Swap in `head-snippet.html` as needed.
4. **Tagline**: "Press. Speak. Done." appears in the presentation mockups only; it is a suggestion, not part of
   the logo files. Approve or replace it before using it.
5. **Khmer**: the wordmark is Latin only. If a Khmer lockup is needed, pair Kantumruy Pro (OFL) with the mark.
6. **Reversed master**: the white symbol master is thinned ~4% (half-weight 17.3 vs 18) for irradiation; the
   exported `*-white.svg` files from the standard masters are not thinned.

## Licences and provenance

- All logo artwork (symbol, wordmark, lockups, icons) is original, drawn from geometry. No third-party marks,
  fonts or raster assets are inside any SVG master or exported variant.
- Supporting typefaces named in the guidelines: Kantumruy Pro (SIL Open Font License), Ubuntu (Ubuntu Font
  Licence). URW Gothic was used only in the round-1 concept sheet as a placeholder and is not part of the kit.
- Library logos were studied for construction only; none were traced or copied.

## Using it in the app

The watch app still ships its old icon at `app/assets/default.s/icon.png`. To switch it to the new mark, copy
`logo/kit/variants/brain-dump-symbol-app-icon-1024.png` (white small-size cut on the Wave Coral tile; the
`-512.png` is the same drawing at 512 px) over that file and rebuild with `cd app && npm run build`.
