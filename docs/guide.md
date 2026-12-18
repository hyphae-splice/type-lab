# User guide

Automata Type Lab grows a typeface letter by letter and lets you shape, check and export it.
This guide follows a typical session from top to bottom.

## 1. Watch it grow

When the page opens it grows the default alphabet: the Life-like **Coral** rule (B3/S45678) on a
64 × 80 grid, traced from your system sans. A loading screen shows the first letter growing and counts
the letters as they finish; *Skip* closes it early and the rest keep growing in the page. Coral was
chosen because it is fast (about 2.5 s for the alphabet, against 11–18 s for Lenia) and reads well:
62 of 62 letters, 82% mean legibility. Lenia is still one click away as the *Lenia stipple* preset.

The specimen at the top shows your text set in the letters as they grow. Below it:

- **Pause / Play**, **Step one generation**, **Restart growth** and a **Speed** slider ("instant" at the far right).
- **Undo regrow / Redo** go back to (and forward from) the last six complete alphabets, with the settings that made them.
- The status line shows the step, the generation limit, and background work such as alternates or rescues.

The **glyph cards** further down show each letter with its legibility score:
green reads correctly above the floor, amber reads correctly below it, red is misread.
Hover a card for the detail from each reader.

## 2. Choose a starting point

At the top of the controls:

- **Start from a preset** applies a complete recipe: Coral crust (the default), Lenia stipple, Marquee bulbs, Chiselled facets, Coral maze, Ball terminals, Typewriter grit, Wild script or Mutant serif. **Save as preset…** keeps your own (stored in this browser and in project files).
- **Copy share link** copies an address that opens the page with your current settings. The link carries the recipe, not the grown letters, so whoever opens it grows the same settings themselves. A share link takes priority over the session saved in that browser.
- **Save project / Open project…** download and reopen everything (settings, letters, hand edits, spacing, presets and an uploaded skeleton font) as a `.atl.json` file. Your session is also saved in the browser automatically; "Start fresh" on the restore message goes back to the defaults.
- **Apply changes to** limits regrowth to capitals, lowercase or digits and punctuation, so you can mix automata in one font.

## 3. Grow

Settings are grouped in folding sections.

**Automaton.** Pick the model and grid (32 × 40 to 128 × 160 cells) and the number of generations. *Model settings* holds each model's own controls:

- **Conway's Life:** birth and decay rates.
- **Life-like:** rule presets (Maze, Coral, Day & Night…), a birth/survival rule editor, birth and decay rates.
- **Lenia:** kernel radius, growth centre μ and width σ, time step, ink threshold.
- **Reaction–diffusion:** presets by look (Swollen, Ball terminals, Heavy, Halo, Freckled), feed and kill rates, steps per generation, ink threshold.
- **Bulbs:** bulb size, size variation, gap, budding. Pairs with the *Lights* display for marquee lettering.

**Shape.** *Growth band* is how far ink may spread from the skeleton. *Contrast* and *Stress angle* make the band wider along one direction, for thick–thin strokes. *Stop at stroke weight* ends growth early. *Chaos* adds noise, and *Grain* biases growth horizontally or vertically. You can also keep skeleton cells alive and mirror symmetric letters.

**Legibility.** *Legibility floor* is the minimum score a step must keep. *Attempts per generation* is how many softened versions of a refused step are tried, *Patience* how many refusals before a letter stops, and *Rescue* how many times a failing letter is regrown from new seeds. *Readers* chooses which readers judge growth and how their scores combine (average or strictest):

- the **custom reader**, distilled from Tesseract and PaddleOCR (on by default);
- the original **neural reader** and the **template matcher**;
- **Tesseract** and **PaddleOCR**, the real OCR engines. These are slow, and download on first use with a loading panel.

See [Readers and OCR](ocr.md) for how they compare.

**Skeleton.** *Skeleton source* decides where skeletons come from:

- **Font skeletons** (the default) are traced from a font.
- **Mutated font skeletons** turn the font skeleton into joints and strokes, then move joints, bend strokes and drop short ones. They change it as far as the readers allow; *How far to mutate* sets how much change the search is rewarded for.
- **Wild strokes** are searched from random curved pen strokes, with no font involved, until the readers agree each letter reads. *Most strokes per letter* caps the count.

Both wild sources share a style across the alphabet, so the letters belong together: stroke weight, curviness (or smoothing), lean, and *Push away from known fonts*, which penalises shapes that look like the template fonts. Choosing a wild source starts a search. The search runs in background workers (one per spare processor core), so the page stays responsive; a progress panel shows each letter's best candidate as it arrives, and you can keep working or stop early. Related letters share their search: once *b* has a skeleton, *d*, *p* and *q* start from mirrored and flipped copies of it, and *n*, *h*, *m* and *u* likewise, which makes families of letters look alike and saves time. Accented letters and the cedilla are composed from the wild base letter plus the font's accent, so *é* matches your wild *e*. Then **Choose skeletons** shows several candidates per letter, ranked by how many readers read them (hover for each reader's verdict). Pick one per letter, or keep the font skeleton, and **Grow with these skeletons**. **More like this** under a candidate breeds new candidates from it (small mutations of that shape) when one is close to what you want. *Search again* on a row re-searches just that letter, and *New wild skeleton* in the letter inspector does the same from a glyph card. Wild skeletons are saved in projects and undo, and they work on every grid size.

The rest of the section applies to every source. Pick a skeleton font, or upload one. Then choose the seed type (centreline, outline, stripes, points or solid), the character set (Basic: 74 characters, or Latin-1: 191), skeleton weight, spur pruning and the random seed.

**Proportions.** x-height, ascenders, descenders, cap height and width remap the letters before they are thinned. The readers judge letters with these changes undone, so a tall x-height is not counted as a misreading.

**Display.** Solid, Cells, Dots or Lights (a night backdrop with glowing bulbs). There are also options to tint the skeleton and to pin a preview on small screens.

## 4. Work on single letters

Click a glyph card to open the letter:

- **Regrow this letter** with the current settings (a different automaton if you like).
- **Lock** keeps it through later regrows.
- **New wild skeleton** (when the skeleton source is mutated or wild) searches new skeletons for just this letter.
- **Edit cells / Edit bulbs:** click or drag to add or remove cells, or click to add or remove bulbs. Edits lock the letter, apply to every alternate, and grow in naturally when you replay growth. **Undo edits** restores the grown letter.

## 5. Reshape

*Reshape after growth* (under the specimen) changes the grown letters without regrowing them:

- **Growth** replays each letter from skeleton (0%) to fully grown (100%); *Animate growth* plays it.
- **Cell size**, **Roundness**, **Width**, **Slant**.
- **Facets** simplify outlines into flat-sided polygons and turn bulbs into polygons. Each outline gets the largest facets it can take without a stroke breaking. With facets on, Roundness becomes **Round corners**.

The specimen, the static font and the variable font all use the same maths, so what you see is what you export.

## 6. Check spacing

The word check reads every letter between its neighbours, both in your specimen text and between
standard neighbours (nXn, HXH, 0X0). With *Fix letters that crowd their neighbours* on (under
*More font options*), a crowded letter first gets a little more space. A step that does not help is
taken back. Letters that still crowd are regrown a few times, judged in that company, and a new
growth is kept only if it reads better there and still reads well on its own. Anything left is
listed under the specimen and marked on its card.

**Check every letter pair** (under *More font options*) goes further. The custom reader reads both letters of every ordered pair of letters and digits, 3,844 pairs, in a few seconds. Crowded pairs get pair kerning (extra space for that pair only), a step at a time, and steps that do not help are taken back. Pair kerning goes into the exported font's kerning table and is saved with the project.

## 7. Export

In **Font file**:

- **Family name** and **Format** (Static or Variable).
- **Try the font here** builds the real font file and loads it into the page, with a **proof sheet**: a size waterfall, pangrams, spacing strings, paragraphs and accented text.
- **Download font (.ttf)**. The expected file size appears below the buttons.
- **Download family (.zip)**: six static styles made from your current shape settings (Regular, Seedling, Condensed, Wide, Oblique or Upright, Faceted or Smooth), the variable font, a README and the project file.

*More font options*: licence (SIL OFL 1.1 or CC0), alternates per letter (cycled by the font's
contextual alternates), spacing, kerning, colour layers (skeleton in an accent colour, static only),
and the variable axes. Variable fonts leave out alternates unless you include them, which keeps
the file about a third of the size. A faceted variable font fixes growth and cell size at your
current settings and keeps Width, Slant and Round corners as axes.

**Download poster (PNG)**, under the specimen text, draws an A-proportioned specimen sheet (2480 × 3508 px, A4 at 300 dpi): the family name, the full character set, your specimen text and a caption saying which rule, how many generations and which skeleton grew it. With the Lights display it is drawn on the night backdrop.

*Copy specimen SVG* and *Copy glyph bitmaps (JSON)* copy the specimen and raw letters to the clipboard.

Variable fonts with a Width axis also get `GPOS` kerning whose values follow the width: at width 70 a pair kerns 70% as much as at 100, and at 130 it kerns 130% as much. The legacy `kern` table, which cannot vary, keeps the default values for older software.

## Tips

- The **Theme** button in the header switches between the system setting, light and dark.
- Lenia gives the richest texture. Raise the growth band and generations for heavier letters.
- Reaction–diffusion is the slowest model; try the 32 × 40 grid first.
- Script skeletons (Chancery) are hard for every reader. Lower the floor or lock the letters you like.
- Tesseract and PaddleOCR make growth several times slower. The custom reader gives you most of their judgement at a fraction of the cost. Use the real engines for a final check, or turn them on before choosing wild skeletons, so their votes appear in the picker.
- Wild searches take about a second per letter at the default effort, divided across the background workers. Search one case at a time with *Apply changes to*, or one letter from the inspector.
- If a regrow ruins letters you liked, press **Undo regrow**.
