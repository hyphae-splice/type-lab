# Readers and OCR

The page judges legibility with up to three readers. Two are always available and fast; the third,
Tesseract, is an established OCR engine that gives an outside opinion at a much higher cost. This
page records how Tesseract is set up, what it measured, and which other OCR engines were evaluated.

## Tesseract in the page

**Status: working.** Tesseract.js 5.1.1 is bundled in `vendor/tesseract/` and served with the site:

| File | Size | Purpose |
|---|---|---|
| `tesseract.min.js`, `worker.min.js` | 190 KB | API and web worker |
| `core/tesseract-core-simd-lstm.wasm.js`, `core/tesseract-core-lstm.wasm.js` | 7.6 MB | WebAssembly engine, LSTM only; the SIMD build is used where the browser supports it |
| `lang/eng.traineddata.gz` | 2.9 MB | English `4.0.0_best_int` model |

Nothing is downloaded until you tick *Tesseract OCR* under Legibility → Readers. The loader
(`tessSource` in `src/app.js`) uses the bundled copy when `vendor/tesseract/` is reachable. Otherwise
it falls back to jsDelivr, with the English data from `tess/eng-data.js`. That fallback is for hosts
that cannot serve `.wasm` or `.gz` files, such as the Claude artifact the page started in.

Each glyph is drawn black on white at 120 px tall with an 18 px margin and smooth scaling, and read
in **single-character mode** (page segmentation mode 10), restricted to letters and digits. A wrong
answer counts against the letter by Tesseract's confidence; a right one counts for it.

### Measurements

All on the default alphabet (Lenia, 64 × 80, system sans), in headless Chrome with one Tesseract worker:

| | Result |
|---|---|
| Start-up from the bundled copy | about 0.5 s |
| Reading speed | about 16 ms per glyph |
| Grown letters and digits read correctly, single-character mode (PSM 10) | 54 of 62 |
| The same, single-word mode (PSM 8, the previous setting) | 48 of 62 |
| Misses in PSM 10 | S→5, U→L, a→3, g→0, j→J, l, q→9, v→y |
| Full alphabet grown with all three readers | 52 s (about 7 s without Tesseract); 62 of 62 read; mean legibility 82% (91% without, because a third, stricter reader is averaged in) |

Punctuation is not checked by any reader, so Tesseract's whitelist leaves it out.

### Upgrading

Tesseract.js is now at version 7. Version 5.1.1 is what the page was tested with. To upgrade, replace
the files in `vendor/tesseract/` from the `tesseract.js`, `tesseract.js-core` and
`@tesseract.js-data/eng` npm packages, update the CDN fallback version in `tessSource`, and run
`tests/test_page.py`.

## Other OCR engines evaluated

| Engine | Runs in the browser via | Size | Status here |
|---|---|---|---|
| **PaddleOCR PP-OCRv4 recogniser** (`@gutenye/ocr-models`, ONNX) | onnxruntime-web | 10.8 MB model, plus the ONNX Runtime WebAssembly build | **Measured:** 51 of 62 on the same glyphs (restricted to letters and digits), about 5 ms each in native onnxruntime on a server CPU. Misses: F→T, f→t, g→9, h→n, j→J, q→g, r→s, t→e, u→a, z→2, 1→g |
| PaddleOCR PP-OCRv5 (`ppu-paddle-ocr`, `paddleocr`, `@paddleocr/paddleocr-js`) | onnxruntime-web | similar | Not tested. Newer recognisers with official and community browser SDKs |
| TrOCR (small printed) via Transformers.js | ONNX Runtime web / WebGPU | tens of MB | Not tested. Reads text lines; heavy for one glyph at a time |
| Florence-2 via Transformers.js | WebGPU | 0.23 B parameters and up | Not tested. A general vision model; far too heavy to run thousands of times per alphabet |
| Scribe.js | Tesseract.js fork | as Tesseract | Not tested. Improves Tesseract for documents; its fork's changes are AGPL, which would not fit an MIT project |
| docTR (TensorFlow.js) | TensorFlow.js | about 10 MB | Not tested. Document OCR (detect, then recognise words) |

### Recommendation

- **Keep Tesseract as the bundled outside opinion.** It is the most accurate engine we measured on grown glyphs, it is small enough to self-host, and it costs nothing until it is switched on.
- **PaddleOCR is not worth adding as a fourth reader yet.** It was less accurate here and would add about 11 MB plus ONNX Runtime. It makes more sense as a *teacher* for a distilled reader (see below), where its disagreements with Tesseract are useful.
- **Large vision models (TrOCR, Florence-2) do not suit this loop.** The page calls a reader thousands of times per alphabet; a model that takes hundreds of milliseconds per call would turn a 7-second grow into hours.
- **The best path to better reading is distillation:** train the small in-page reader to imitate Tesseract and PaddleOCR on grown glyphs. You keep the outside opinions at the cost of the reader the page already runs. See [Distillation ideas](distillation.md).
