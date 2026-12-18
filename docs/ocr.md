# Readers and OCR

The page judges legibility with up to five readers. Three are always available and fast: the custom
reader (distilled from the two OCR engines), the original neural reader and the template matcher. Two are
real OCR engines, Tesseract and PaddleOCR, which give outside opinions at a much higher cost. This page
records how the engines are set up, how all the readers compare, and which other engines were evaluated.

## Tesseract in the page

**Status: working.** Tesseract.js 7.0.0 is bundled in `vendor/tesseract/` and served with the site:

| File | Size | Purpose |
|---|---|---|
| `tesseract.min.js`, `worker.min.js` | 190 KB | API and web worker |
| `core/tesseract-core-relaxedsimd-lstm.wasm.js`, `core/tesseract-core-simd-lstm.wasm.js`, `core/tesseract-core-lstm.wasm.js` | about 11 MB | WebAssembly engine, LSTM only; the fastest build the browser supports is chosen at start-up (version 7 needs all three present) |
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

### Version 7

The page moved from Tesseract.js 5.1.1 to 7.0.0 (core 7.0.0) in December 2026. On the Coral default
alphabet both versions read the same 41 of 62 grown letters; version 7 started a little faster
(0.6 s against 0.8 s) and read at the same speed (1.7 s against 1.6 s for 62 letters). The upgrade
was kept for maintenance, not accuracy. Note that the npm `latest` tag of `tesseract.js-core` still
pointed at 6.x at the time; version 7 of the API needs core 7, which adds the relaxed-SIMD build.

To upgrade again, replace the files in `vendor/tesseract/` from the `tesseract.js`,
`tesseract.js-core` and `@tesseract.js-data/eng` npm packages, update the CDN fallback version in
`tessSource`, and run `tests/test_page.py`.

The Coral default is harder for Tesseract than the old Lenia default (41 against 54 of 62), mostly
because its crusty edges read as noise in single-character mode; the custom reader and PaddleOCR
are less affected. Growth is random, so the count varies between runs (35 to 41 of 62 seen); the test suite's Tesseract threshold is 50% for this reason.

## PaddleOCR in the page

**Status: working.** The PP-OCRv4 recogniser runs on ONNX Runtime Web 1.31.1, bundled in `vendor/onnxruntime/`
(15 MB, WebAssembly with SIMD) and `vendor/paddleocr/` (10.8 MB model and its character list). Where those
folders are absent, it loads from jsDelivr. Tick *PaddleOCR* under Legibility → Readers; a loading panel shows the
download. Each glyph is drawn as for Tesseract, scaled to 48 px tall, and a letter's confidence is the
probability of its best frame, restricted to letters and digits.

| | Result |
|---|---|
| Start-up from the bundled copy | about 2 s |
| Full alphabet grown with neural, template and PaddleOCR | 59 s; 62 of 62 read |
| Quantising the model to int8 | only 2% smaller (most weight is in convolutions that do not quantise); not used |
| A smaller English-only model | PP-OCRv5's English recogniser would cut the download, but the copies we could reach were Git LFS pointers rather than the model, and no other host had it; PP-OCRv4 stays for now |

## Which reader is best?

All four readers were compared on glyphs from 31 held-out fonts, grown in the page by every automaton
(`train/distill/evaluate.py`):

| Test | Original neural | Tesseract | PaddleOCR | Custom |
|---|---|---|---|---|
| Letters both OCR engines can read: read correctly | 96.0% | 100% | 100% | 96.8% |
| Every growth stage: read as the intended letter | 90.1% | 48.0% | 50.2% | 69.7% |
| Pixel shapes made to fool the original reader: fooled | 26.4% | 2.7% | 0.0% | 0.7% |
| Stroke shapes made to fool the original reader: fooled | 30.9% | 3.2% | 0.9% | 2.8% |
| Growth stages: agrees with the two engines' combined reading | 46.9% | 56.7% | 83.4% | 68.6% |
| Letters beside neighbours: agrees with the combined reading | 44.8% | 54.2% | 83.6% | 67.7% |
| Time per glyph in Chrome | under 0.1 ms | about 16 ms | about 20 ms | about 1 ms |

- **Tesseract and PaddleOCR are about equally strict** and disagree with each other often. PaddleOCR reads stippled and broken growth slightly better; Tesseract reads clean, thin letters slightly better. Neither can be fooled by shapes tuned against the original reader.
- **The original neural reader is lenient.** It reads 90% of growth stages as the intended letter where the engines read about half, and about a quarter of the fooling shapes fool it. Wild skeleton search exposed this: searched against it alone, scribbles score 100%.
- **The custom reader is the combination you asked about:** one small network trained to imitate both engines at once (see [distillation](distillation.md)). It keeps real letters (96.8%), is almost never fooled (it reads 0.6% of the fooling shapes both engines reject, against the original's 27.8%), and runs about 20 times faster than either engine. It approximates them, though: on everything it agrees with their combined reading about 69% of the time.

**Recommendation.** The custom reader is the default in the growth loop and in wild skeleton search. Use the
real engines as the final check: turn them on before choosing wild skeletons, and their votes appear in
the picker and they polish the top candidates. You can also turn them on for a final regrow.

## Other OCR engines evaluated

| Engine | Runs in the browser via | Size | Status here |
|---|---|---|---|
| **PaddleOCR PP-OCRv4 recogniser** (`@gutenye/ocr-models`, ONNX) | onnxruntime-web | 10.8 MB model, plus the ONNX Runtime WebAssembly build | **Now built in** (above). |
| PaddleOCR PP-OCRv5 (`ppu-paddle-ocr`, `paddleocr`, `@paddleocr/paddleocr-js`) | onnxruntime-web | similar | Not tested. Newer recognisers with official and community browser SDKs |
| TrOCR (small printed) via Transformers.js | ONNX Runtime web / WebGPU | tens of MB | Not tested. Reads text lines; heavy for one glyph at a time |
| Florence-2 via Transformers.js | WebGPU | 0.23 B parameters and up | Not tested. A general vision model; far too heavy to run thousands of times per alphabet |
| Scribe.js | Tesseract.js fork | as Tesseract | Not tested. Improves Tesseract for documents; its fork's changes are AGPL, which would not fit an MIT project |
| docTR (TensorFlow.js) | TensorFlow.js | about 10 MB | Not tested. Document OCR (detect, then recognise words) |

### Notes

- An English-only PaddleOCR recogniser (about 7 MB, 95 characters) or a PP-OCRv5 model would be smaller or more accurate than the bundled Chinese/English one; either drops in by replacing `vendor/paddleocr/`.
- Large vision models (TrOCR, Florence-2) do not suit this loop: the page calls a reader thousands of times per alphabet.
