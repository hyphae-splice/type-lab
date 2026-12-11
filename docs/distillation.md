# Distillation ideas

Distillation trains a small, fast model (the *student*) to imitate a larger or slower one (the
*teacher*). Automata Type Lab is a good fit: it calls its readers thousands of times per alphabet,
the slow readers are the most informative, and the training data is free, because `train/gen.py`
already grows unlimited labelled glyphs.

The ideas below are ordered by value for effort. None of them is implemented yet.

## 1. Distil Tesseract and PaddleOCR into the neural reader

**Why:** Tesseract adds an independent opinion but makes growth about 7 times slower (52 s instead of 7 s for an alphabet) and costs 10 MB to load.

**How:**
1. Generate grown glyphs with `train/gen.py`, at the page's grid sizes and for all five models.
2. Read each one with native Tesseract (the `tesseract` CLI with `--psm 10` and the same whitelist) and with PaddleOCR's recogniser in onnxruntime. Keep each teacher's full output distribution, or at least its top answers with confidence.
3. Train the student on a blend of the true label and the teachers' soft outputs (the standard distillation loss, with a temperature of 2–4).
4. Export it as `model.json`, as today, or as a second head on the same network.

**Result:** a reader that has learned where Tesseract and PaddleOCR disagree with the font's
intention, at the cost of one small forward pass. Keep real Tesseract as an optional final check.

## 2. Distil the whole legibility score into one regression head

**Why:** the score today is three readers, margin arithmetic, seed normalisation and a counter penalty.

**How:** record the page's combined score (with Tesseract on) for many grown glyphs, and train a small network to predict it from the 16 × 20 map. The training data can come from the page itself through `AutomataType.legibility`, or from a Node port of the scoring.

**Result:** one forward pass per candidate instead of three readers. It is also differentiable,
which opens up idea 5.

## 3. A convolutional student

**Why:** the MLP sees the 16 × 20 map as a flat vector, so small shifts cost it accuracy.

**How:** train a tiny CNN (two or three 3 × 3 layers, about 20–50 K parameters) on the same data, using an ensemble teacher: the current MLP, the template matcher and Tesseract together.

**Result:** better tolerance of shifted and stippled letters at a similar size. In the browser it can run as plain JavaScript loops, or through WebGL for whole alphabets at once.

## 4. A pair reader for spacing

**Why:** the word check only tests letters in the specimen and three standard flanks, and kerning uses a geometric clearance rule.

**How:** grow many letter triplets, read the middle letter in context with the current readers (or with Tesseract reading the whole triplet), and train a model that predicts in-context legibility from the left letter's right envelope, the middle letter and the right letter's left envelope.

**Result:** fast enough to score every pair in the font, so kerning and crowding fixes can cover all pairs, not just the specimen.

## 5. A neural cellular automaton distilled from the growth loop

**Why:** the growth loop proposes, judges, softens and retries. Most of its time goes on rejected steps.

**How:** collect accepted growth trajectories (skeleton → masters) from the page for each model. Train a neural cellular automaton (a small per-cell network applied in parallel, as in Mordvintsev et al., *Growing Neural Cellular Automata*, 2020) to reproduce them, conditioned on the skeleton and a style code. Alternatively, train it directly against the differentiable score from idea 2, plus a style loss.

**Result:** letters that grow legibly in one pass with no rejections, on the GPU, a whole alphabet at once. The original automata stay as the "wild" mode and as the source of training data.

## 6. Predict which seeds will fail

**Why:** rescue regrows failing letters from new random seeds, up to six tries each.

**How:** log (letter, settings, seed, outcome) from real sessions or batch runs, and train a classifier that predicts failure from the first generation or two.

**Result:** failing growths are abandoned early, and rescue tries the most promising seeds first.

## Practical notes

- The training pipeline already exists: `gen.py` renders and grows glyphs in Python (it mirrors the page's automata), `fit.py` trains with scikit-learn, and `export.py` quantises to int8 and checks the quantised model against the float one.
- Native Tesseract and onnxruntime are both quick to call from Python, so teacher labelling of a few hundred thousand glyphs takes minutes to hours on a laptop, not days.
- Keep a held-out set of *fonts* (not just glyphs) for validation, as `gen.py` does, so the student learns letters rather than memorising particular typefaces.
