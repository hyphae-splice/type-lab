# Automata Type Lab

Typefaces grown by cellular automata, checked by machine readers, exported as real font files. Everything runs in the browser.

**Live:** https://hyphae-splice.github.io/type-lab/

Each letter starts as a skeleton traced from a font. A cellular automaton (Lenia, Conway's Life, a Life-like rule, Gray–Scott reaction–diffusion or budding "bulbs") grows it inside a band around that skeleton. After every generation, readers check that the letter still reads as itself: a small neural network, a template matcher and, optionally, Tesseract OCR. Growth that drops a letter below the legibility floor is refused. You can then reshape the result, set it in a proof sheet and download a TrueType font, a variable font or a whole family.

## What it does

- **Five automata** with presets, plus rule editing, symmetry, contrast and stress angle. You can mix automata by growing capitals with one and lowercase with another.
- **Nine bundled skeleton fonts** (geometric, grotesque, humanist, serif, schoolbook, Bookman, typewriter, chancery, pixel), your system fonts, or a font you upload. Proportion sliders for x-height, ascenders, descenders, cap height and width.
- **Three readers** with a legibility floor, attempts per generation, patience and rescue of failing letters. A word check reads each letter between its neighbours, loosens spacing where letters crowd, and regrows the ones that still do.
- **Reshape after growth** without regrowing: replay the growth, and change cell size, roundness, width, slant and facets (flat-sided polygons, with optional round corners).
- **Font export:** static TrueType with kerning, contextual alternates and optional colour layers. Variable fonts with Growth, Cell size, Roundness, Width and Slant axes; faceted variable fonts with Width, Slant and Round corners. A family .zip with six styles, a variable font, a README and the project file.
- **Per-letter control:** regrow, lock or hand-edit any letter. Edits apply to every alternate and replay through the growth.
- **Work is kept:** autosave in the browser, project files you can download and reopen, undo and redo for whole regrows, and built-in and saved presets.

## Run it locally

The site is a single `index.html` plus `vendor/tesseract/`. Serve the folder over HTTP; Tesseract's web workers will not start from a `file://` URL:

```sh
python3 -m http.server 8000
# open http://localhost:8000/
```

Everything except Tesseract also works when you open `index.html` directly.

## Build and test

`index.html` is built from `src/` and the trained data in `train/`:

```sh
python3 build.py                   # writes index.html
pip install playwright fonttools && python3 -m playwright install chromium
python3 tests/test_page.py         # end-to-end checks in headless Chromium
```

| Path | What it is |
|---|---|
| `index.html` | The built page (what GitHub Pages serves) |
| `src/` | Page source: `body.html`, `base.css`, `extra.css`, `app.js` |
| `train/` | Neural reader training (`gen.py`, `fit.py`, `export.py`), skeleton font subsetting (`subset_seeds.py`), and their outputs (`model.json`, `seed_fonts.json`) |
| `vendor/tesseract/` | Tesseract.js 5.1.1, its LSTM WebAssembly core, and English `best_int` data |
| `tests/test_page.py` | End-to-end test in headless Chromium |
| `docs/` | Guides and design notes |
| `licenses/` | Full licence texts for this project and bundled third-party parts |

## Documentation

- [User guide](docs/guide.md): the controls and a typical workflow
- [How it works](docs/how-it-works.md): skeletons, automata, readers, scoring, spacing, facets and the font writer
- [Readers and OCR](docs/ocr.md): Tesseract status, measured accuracy, and other OCR engines we evaluated
- [Distillation ideas](docs/distillation.md): ways to make the readers and growth faster or smarter
- [Training the neural reader](docs/training.md): regenerate the data, retrain and re-export
- [Research report](docs/research/cellular-automata-typeface-design.md): cellular automata in typeface design, prior art and techniques

## Licence

- **Code** (`src/`, `build.py`, `train/*.py`, `tests/`) and the trained reader weights: [MIT](LICENSE).
- **Documentation and other non-code content** (`docs/`, this README, the research report): [Creative Commons Attribution 4.0 International](LICENSE-DOCS.md) (CC BY 4.0).
- **Third-party parts keep their own licences:** the bundled skeleton fonts (SIL OFL 1.1, GUST Font License) and Tesseract.js with its data (Apache 2.0). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- **Fonts you grow** carry the licence you choose when exporting (SIL OFL 1.1 or CC0). A font grown from a skeleton font may count as a derivative of it, so check that font's licence before sharing. The page shows the source and licence of each skeleton.
