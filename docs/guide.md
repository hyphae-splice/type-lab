# User guide

Automata Type Lab grows a typeface letter by letter and lets you shape, check and export it.
This guide follows a typical session from top to bottom.

## 1. Watch it grow

When the page opens it grows the default alphabet: Lenia on a 64 × 80 grid, traced from your
system sans. The specimen at the top shows your text set in the letters as they grow. Below it:

- **Pause / Play**, **Step one generation**, **Restart growth** and a **Speed** slider ("instant" at the far right).
- **Undo regrow / Redo** go back to (and forward from) the last six complete alphabets, with the settings that made them.
- The status line shows the step, the generation limit, and background work such as alternates or rescues.

The **glyph cards** further down show each letter with its legibility score:
green reads correctly above the floor, amber reads correctly below it, red is misread.
Hover a card for the detail from each reader.

## 2. Choose a starting point

At the top of the controls:

- **Preset** applies a complete recipe: Lenia stipple, Marquee bulbs, Chiselled facets, Coral maze, Ball terminals or Typewriter grit. **Save as preset…** keeps your own (stored in this browser and in project files).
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

**Legibility.** *Legibility floor* is the minimum score a step must keep. *Attempts per generation* is how many softened versions of a refused step are tried, *Patience* how many refusals before a letter stops, and *Rescue* how many times a failing letter is regrown from new seeds. *Readers* chooses the neural reader, the template matcher and Tesseract, and how their scores combine (average or strictest). See [Readers and OCR](ocr.md).

**Skeleton.** Pick a skeleton font, or upload one. Then choose the seed type (centreline, outline, stripes, points or solid), the character set (Basic: 74 characters, or Latin-1: 191), skeleton weight, spur pruning and the random seed.

**Proportions.** x-height, ascenders, descenders, cap height and width remap the letters before they are thinned. The readers judge letters with these changes undone, so a tall x-height is not counted as a misreading.

**Display.** Solid, Cells, Dots or Lights (a night backdrop with glowing bulbs). There are also options to tint the skeleton and to pin a preview on small screens.

## 4. Work on single letters

Click a glyph card to open the letter:

- **Regrow this letter** with the current settings (a different automaton if you like).
- **Lock** keeps it through later regrows.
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

*Copy specimen SVG* and *Copy glyph bitmaps (JSON)* copy the specimen and raw letters to the clipboard.

## Tips

- Lenia gives the richest texture. Raise the growth band and generations for heavier letters.
- Reaction–diffusion is the slowest model; try the 32 × 40 grid first.
- Script skeletons (Chancery) are hard for every reader. Lower the floor or lock the letters you like.
- Tesseract makes growth several times slower. Use it for a final check, or turn it on, regrow, then turn it off.
- If a regrow ruins letters you liked, press **Undo regrow**.
