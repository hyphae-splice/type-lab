# How it works

This is the pipeline behind each letter, in the order the page runs it. Function names refer to `src/app.js`.

## 1. Skeleton

The letter is drawn from the chosen skeleton font onto a canvas at the grid's supersampled
resolution (`raster`). Proportion settings remap rows and columns before thinning. The raster is
thinned to a one-cell centreline with Zhang–Suen thinning (`thin`), and short spurs are optionally
pruned (`prune`). The seed type then decides what the automaton starts from: the centreline, the
outline of the filled letter, horizontal stripes, sparse points, or the solid letter.

### Wild skeletons

With *Skeleton source* set to mutated or wild, `skelRaster` returns a searched skeleton instead of the font
letter, before thinning, so everything downstream is unchanged. Skeletons are stored in unit coordinates
as joints and strokes:

- **Mutated** (`skelGraph`). The font skeleton's end and branch pixels become shared joints, and the
  pixel runs between them become strokes, simplified with Douglas–Peucker. A mutation moves a joint
  (within a radius that grows with *How far to mutate*), moves or inserts a bend, or drops a short stroke.
  The score rewards readability, capped so that clearer is not endlessly better, plus novelty
  (1 minus the overlap with the original drawing).
- **Wild.** 1 to 6 quadratic pen strokes start at random in the letter's box. A mutation nudges a control
  point (curviness limits how far the middle point leaves the chord), adds, removes or moves a stroke.
  The score rewards readability and penalises extra strokes.

Both are hill-climbed with the custom reader (`makeSearch` and `searchCore`), with several restarts per letter.
The search runs in a pool of Web Workers built from the search functions' own source (`WORKER_FNS`), one per spare
core; OCR polishing and voting stay on the main thread, where the engines live. Related letters seed each other
(`RELATED`, `relatedStarts`): a finished *b* becomes a mirrored start for *d*, a flipped one for *p* and *q*, and so on
for *n h m u*. Letters are searched in an order (`WILD_ROOTS`) that puts those roots first. *More like this* restarts
the search from one chosen skeleton (breeding). The
template matcher's confidence is subtracted when *Push away from known fonts* is on. Distinct
candidates are kept, every enabled reader votes on them (`verifyCandidate`), and the picker shows them
ranked by votes. Stroke weight, curviness and lean are drawn the same way for every letter (`renderSkel`).

The grid is W × 5W/4 cells (32 × 40 up to 128 × 160). The baseline sits at 15/16 of the width
(`BASE`), and one cell is `U` font units (40 down to 10), so the em is always 1200 units.

## 2. Growth band

Growth is confined to a soft band around the seed: a sigmoid of the Euclidean distance transform
from the seed (`bandField`, Felzenszwalb's exact EDT). With **contrast**, each skeleton cell gets a
stroke orientation from the local structure tensor, and the band widens across strokes at the
**stress angle**, which gives thick–thin modulation.

## 3. Automata

Each model proposes the next generation for every letter (`propose`):

| Model | State | Step |
|---|---|---|
| Conway's Life / Life-like | binary cells | B/S rule on the 8-neighbourhood, with birth and decay probabilities, optional grain bias, all weighted by the band |
| Lenia | continuous field | ring-kernel convolution, Gaussian growth function (μ, σ), time step dt; ink where the field passes a threshold |
| Reaction–diffusion | Gray–Scott A/B fields | several diffusion–reaction substeps per generation; ink where B passes a threshold; the band anchors B so patterns stay inside the letter |
| Bulbs | discs | each disc buds new discs that touch it, if they fit inside the band without overlapping |
| Neural growth (experimental, shown only when trained weights exist) | 10 numbers per cell (channel 0 is ink) | a learned update rule: each cell sees its own state, its neighbours' Sobel gradients and the seed; a small network (33 → 24 → 10) adds a change; half the cells update each step (`ncaStep`) |

Symmetric letters can be mirrored about their axis every step. Skeleton cells can be anchored so
they never die.

## 4. Readers and the legibility score

Every candidate step is judged (`legibility`). The glyph is blurred and pooled to a 16 × 20
feature map, roughly the coarse detail people use to recognise letters, so fine cell texture is not
penalised. Readers:

- **Neural reader.** A 320 → 256 → 128 → 63 MLP. Its 63 classes are 62 letters and digits plus a "not a letter" class. It was trained on glyphs from 214 fonts grown with these automata and quantised to int8 (about 120 KB), and is about 92% accurate on held-out fonts with lookalikes merged. See [training](training.md).
- **Template matcher.** It compares the feature map with system fonts rendered the same way.
- **Custom reader** (`crRun`). A small CNN distilled from Tesseract and PaddleOCR; see [distillation](distillation.md).
  Its input is ink density on a 32 × 40 grid. Three 3 × 3 convolutions (8, 16 and 32 channels, each followed by
  2 × 2 max-pooling) feed a 96-unit layer and two heads: a reading over 63 classes, and a score for each
  character, which predicts the margin by which the two OCR engines together would read the glyph as it.
  The score head stands in for the margin, so this one reader carries the combined judgement.
  About 0.9 million multiply-adds per glyph, with int8 weights (about 90 KB).
- **PaddleOCR** (optional). The PP-OCRv4 recogniser on ONNX Runtime Web reads the same image as Tesseract, scaled to 48 px tall; a letter's confidence is its best frame's probability.
- **Tesseract** (optional). Each glyph goes to Tesseract.js as an upscaled, padded image in single-character mode, restricted to letters and digits. See [Readers and OCR](ocr.md).

Each reader's score is the **margin** by which the intended letter beats the best other letter.
Lookalikes that fonts share count as one answer (I l 1, O 0 o, C c, S s, V v, W w, X x, Z z, U u, K k, P p).
Scores are normalised against the clean seed font. Where a reader cannot read the seed itself (a
script capital, say), the letter is judged against what that reader reads the seed as. Readers are
combined by average or strictest. A **counter penalty** applies when growth closes a hole the
letter should have, such as the bowl of a, b or e. Accented letters are read as their base letter
with the accent region cut away.

## 5. Accepting growth

Rescue uses a **seed-failure predictor**. Three generations into an attempt it records nine numbers: the
score and raw margin, whether the letter reads, the acceptance rate, refusals, ink growth, the starting
score, the floor and the generation limit, plus the model. A logistic regression trained on 5,188
attempts (`train/distill/fit_fail.py`) gives the chance the attempt ends badly. Above 0.85, rescue
abandons it and tries the next seed.

A step is accepted if it keeps the letter above the floor, or makes a letter below the floor
clearer (`better`). A refused step is retried with softened versions (a blend of old and new) up
to *Attempts per generation*. After *Patience* refusals in a row, the letter is held. When all
letters finish, **rescue** regrows letters that ended misread, below the floor, or held early,
using new random seeds, and keeps the best attempt. Alternates (up to 4 per letter) are grown the
same way with different seeds.

Growth runs on the page's main thread in short slices (about 12 ms) between interface events, so
the controls stay responsive. With Tesseract on, letters are read in parallel by Tesseract's workers.

## 6. Spacing and the word check

Each letter's sidebearings come from its ink near the x-height band, so round and open shapes get
less space than straight ones (`metrics`). Kerning uses each letter's **envelope**: per row, the
closest ink on each side over all its alternates, so one value suits whichever alternate turns
up. Clearance is measured in two dimensions, so diagonals and overhangs cannot interlock (`kernPair`).

The **word check** (`wordCheck`) reads each letter between its neighbours, in the specimen text and
between standard flanks (nXn, HXH, 0X0). A crowded letter gets extra sidebearing a step at a time,
and a step that does not raise its score is undone. Letters still crowded are regrown, judged
between the neighbours that crowded them (`fixCrowded`).

**Pair check** (`pairCheck`). The custom reader reads both letters of every ordered pair, each in the view `contextGrid` builds. Crowded pairs get pair kerning (`PAIRK`), applied in the specimen, the word check and the font's `kern` table.

## 7. Reshaping, facets and the variable model

Growth is recorded as **masters**: five snapshots from skeleton (0) to fully grown (100). Every cell
gets a growth curve across them, so the Growth slider and the variable font's GROW axis
interpolate between masters (`paramCells`, `growAt`). Cell size, roundness (a square morphing into a
circle drawn with quadratic curves), width and slant are applied per cell. Hand edits are replayed
through the masters: an added cell appears when its neighbours first did (`replayEdits`).

**Facets** (`facetPolys`). The letter is traced into closed outlines (`traceLoops`), and each outline
is simplified with Douglas–Peucker. Each outline gets the largest tolerance that passes three
checks (`facetFit`):

1. Its filled area stays within limits.
2. No horizontal or vertical slice of a stroke loses more than 60% of its ink (`runsKept`), which catches strokes that taper into slivers.
3. It does not cross itself.

Outlines that end up crossing each other step back to fine facets. Round corners replace each
corner with a quadratic curve that starts a fraction of the way along both edges (`roundCorners`).

## 8. The font writer

`buildFont` writes TrueType directly, with no font library:

- `glyf` outlines. Cells are traced and merged into outlines; reshaped cells become squares or circles of 8 off-curve points; facets become polygons. Where every cell is full size and fully grown or absent, reshaped letters stay merged outlines.
- `cmap` format 4, `hmtx`, area-based spacing, and a legacy `kern` table built from the envelopes.
- Variable fonts with a Width axis add `GPOS` pair kerning (`gposKern`): PairPos format 1 with an X-advance device table per value, pointing into an item variation store in `GDEF` 1.3. Two regions on the width axis carry ±30% of each value, so kerning scales with width as the outlines do.
- `GSUB` `calt`, which cycles alternates as you type.
- `COLR`/`CPAL` colour layers (skeleton in the accent colour), static fonts only.
- `name` (with the licence and skeleton credit), `OS/2` Unicode ranges, and vertical metrics with typo = hhea and line gap 0.
- Variable fonts get `fvar`, `STAT` and `gvar`. Every cell alive at any master exists in every glyph, so outlines stay compatible. Products such as size × growth become tuples on combined regions, and GROW uses intermediate regions, one per master. Points the font can infer are left out of the deltas to save space. Faceted variable fonts use three points per corner (on, off, on) and move the on-curve points along their edges for Round corners. Every point is listed in every tuple there, so nothing is interpolated by mistake.

The family export builds each style by temporarily setting the shape parameters, then zips the
results with a small ZIP writer (deflate through `CompressionStream` where available).

## 9. Keeping work

- **Autosave.** Settings, letters (five masters each, packed one bit per cell), hand edits and spacing adjustments are gzipped into `localStorage`. If they do not fit, only the settings are kept.
- **Project files.** The same data as JSON, plus presets and any uploaded skeleton font.
- **Undo.** Snapshots of the last six complete alphabets, kept in memory.

## Debug API

`window.AutomataType` exposes hooks the tests use:

- `state()` and `setPar({...})`
- `buildFont(opts)` and `buildFamily()`
- `projectData()` and `loadProject(data)`
- `openInspector(i)`
- `ensureTess()`, `readTess(grid, i)` and `tessState()`
- `legibility(grid, i)`
