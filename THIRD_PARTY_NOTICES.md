# Third-party notices

Automata Type Lab bundles the following third-party components. Each keeps its own licence;
full texts are in [`licenses/`](licenses/).

## Skeleton fonts (embedded in `index.html` and `train/seed_fonts.json`)

Each font is subset to the page's character set (Basic Latin, Latin-1 and a few symbols), with
hinting and layout tables removed. Each is renamed "ATL Seed <style>", as the OFL requires of
modified versions that keep Reserved Font Names. The original copyright notice is kept in name ID 0.

| Style in the page | Source font | Licence |
|---|---|---|
| Geometric | Poppins — © 2020 The Poppins Project Authors | SIL Open Font License 1.1 — [OFL-1.1.txt](licenses/OFL-1.1.txt) |
| Grotesque | Inter — © 2016 The Inter Project Authors | SIL Open Font License 1.1 |
| Humanist | Carlito — © 2013 The Carlito Project Authors | SIL Open Font License 1.1 |
| Sturdy serif | Caladea — © 2012 The Caladea Project Authors | SIL Open Font License 1.1 |
| Schoolbook | TeX Gyre Schola — © 2006, 2009 B. Jackowski and J.M. Nowacki, for the TeX user groups | GUST Font License — [GUST-FONT-LICENSE.txt](licenses/GUST-FONT-LICENSE.txt) |
| Bookman | TeX Gyre Bonum — same authors | GUST Font License |
| Typewriter | TeX Gyre Cursor — same authors | GUST Font License |
| Chancery | TeX Gyre Chorus — same authors | GUST Font License |
| Pixel | GNU Unifont — © 1998–2023 Roman Czyborra, Paul Hardy and contributors | SIL OFL 1.1, or GNU GPL 2+ with the font embedding exception |

## Tesseract OCR (`vendor/tesseract/`)

| File | Project | Licence |
|---|---|---|
| `tesseract.min.js`, `worker.min.js` | [Tesseract.js](https://github.com/naptha/tesseract.js) 5.1.1 | Apache 2.0 — [Apache-2.0-tesseract.js.txt](licenses/Apache-2.0-tesseract.js.txt) |
| `core/*.wasm.js` | [tesseract.js-core](https://github.com/naptha/tesseract.js-core) 5.1.1, a WebAssembly build of [Tesseract](https://github.com/tesseract-ocr/tesseract) | Apache 2.0 — [Apache-2.0-tesseract.js-core.txt](licenses/Apache-2.0-tesseract.js-core.txt) |
| `lang/eng.traineddata.gz` | English `4.0.0_best_int` data from [tessdata](https://github.com/tesseract-ocr/tessdata), packaged as `@tesseract.js-data/eng` | Apache 2.0 |

## PaddleOCR (`vendor/onnxruntime/`, `vendor/paddleocr/`)

| File | Project | Licence |
|---|---|---|
| `ort.wasm.min.js`, `ort-wasm-simd-threaded.mjs`, `ort-wasm-simd-threaded.wasm` | [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) 1.31.1 | MIT, © Microsoft Corporation — [MIT-onnxruntime.txt](licenses/MIT-onnxruntime.txt) |
| `rec.onnx`, `keys.txt` | PP-OCRv4 Chinese/English recogniser and its character list from [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR), converted to ONNX and packaged as [`@gutenye/ocr-models`](https://github.com/gutenye/ocr) 1.4.2 | Apache 2.0 (PaddleOCR models); MIT (packaging) — [Apache-2.0-tesseract.js.txt](licenses/Apache-2.0-tesseract.js.txt) holds the Apache 2.0 text |

## Web fonts used by the interface

The page loads Instrument Sans and Martian Mono from Google Fonts (SIL OFL 1.1). They are not
bundled; they are requested from fonts.googleapis.com when the page opens.

## Training data

The custom reader (`train/custom_reader.json`) and the seed-failure
predictor (`train/fail_model.json`) were trained on glyphs grown in the page from the same 214 fonts, labelled by
Tesseract 5.3.4 and the PaddleOCR model above. They hold only network weights.


The neural reader in `train/model.json` was trained on glyphs rendered from 214 font files
installed on a Debian system (listed in `train/fonts.json`) and grown with the page's automata.
No font data is included in the weights file; it holds only the network's int8 weights.
