# Distillation

Distillation trains a small, fast model (the *student*) to imitate larger or slower ones (the *teachers*).
Automata Type Lab calls its readers thousands of times per alphabet, and the slow readers are the most
informative. All six ideas from the first roadmap were built; five work and are in the page, and one (neural growth) is not working yet. The pipeline is in
`train/distill/`; everything runs on a laptop CPU in about an hour.

## The data

1. **Harvest** (`harvest.py`). Headless Chrome loads each of the 211 training fonts into the page as an uploaded
   skeleton, picks a random automaton (Lenia, Life-like, Conway, reaction–diffusion or bulbs), random settings and a
   grid size (32, 64 or 96), and grows the alphabet. Every letter is kept at its five growth stages, from skeleton to
   fully grown: 65,100 glyphs, exactly as the page's readers see them.
2. **Synthetic examples** (`synth.py`). 5,000 junk shapes (blobs, stipple, broken strokes), 4,000 random pen
   scribbles, and 2,700 shapes hill-climbed until the original neural reader reads them as a target letter
   (pixel and stroke "fooling" shapes, the failure mode wild skeletons exposed).
3. **In-context views** (in `teach.py`). 18,000 letters with random neighbours' ink copied in at random spacing,
   as the page's word check sees them.
4. **Teacher labels** (`teach.py`). Every one of the 94,800 glyphs is read by native Tesseract 5.3.4 (through its C
   API, `tess_api.py`, with ranked alternatives and confidences), by PaddleOCR PP-OCRv4 (`paddle_api.py`, ONNX
   Runtime) and by the original neural reader. Fonts are split, not glyphs: 31 fonts are held out for testing.

## 1 and 3. The custom reader: Tesseract and PaddleOCR in one small CNN

`train_student.py` trains a convolutional student. Its input is ink density on 32 × 40 cells, finer than the
original reader's blurred 16 × 20 map. Three 3 × 3 convolutions (8, 16, 32 channels, max-pooled) feed 96 units
and two heads. The reading head is trained against a blend of the intended letter and both engines' soft
readings: synthetic shapes take the "not a letter" class where the engines reject them. It runs in the page in
plain JavaScript in about 1 ms per glyph, with 79 KB of int8 weights. The JavaScript and PyTorch versions agree
on every test glyph's top answer.

Results on held-out fonts, from [Readers and OCR](ocr.md): the custom reader reads 97.0% of the letters both
engines read, and is fooled by 0.6% of the shapes both engines reject; the original reader is fooled by 27.8%.

### Hard negatives

Wild skeleton search is an optimiser pointed at the custom reader, so it finds the reader's blind spots.
`mine.py` does the same on purpose: it hill-climbs stroke shapes until the student reads them as a chosen
letter (1,300 shapes in two processes). `teach_mined.py` has Tesseract and PaddleOCR label them and appends
them to `teach.npz` as kind 4, with one in five held out. The engines agreed with the student on only 123 of
the 1,300. Retraining on the rest changed the held-out numbers like this:

| | Before | After |
|---|---|---|
| Mined shapes both engines reject, read as the target by the custom reader | 17.0% | 2.2% |
| Legible growth read correctly | 96.8% | 97.0% |
| Growth agreeing with the OCR consensus | 68.6% | 68.7% |

So the reader is much harder to fool, and costs nothing on real letters.

## 2. One score instead of three readers

The student's second head predicts, for each of the 62 characters, the margin by which Tesseract and PaddleOCR
together would read the glyph as that character. The page uses it as the custom reader's score, so one
forward pass carries the engines' combined judgement into the accept/reject loop and into wild skeleton search.
On held-out glyphs its predictions correlate with the engines' actual combined margin at r = 0.80 (mean error 0.27
on a scale from −1 to 1).

## 4. The pair reader

Because the student was also trained on in-context views, it doubles as a pair reader. **Check every letter
pair** reads both letters of all 3,844 ordered pairs of letters and digits in about 8 seconds. It adds pair
kerning to crowded pairs, a step at a time, and takes back steps that do not help. A pair counts as crowded when a letter reads
clearly worse beside that partner than its own median beside all partners, and below the floor; the reader
marks any neighbouring ink down a little, so a fixed threshold would flag most pairs. On the default alphabet it
found 190 crowded pairs and fixed 177. Pair kerning is applied in the specimen, the word check and the font's
kerning table. On views with neighbours it agrees with the engines' combined reading 67.7% of the time, against
44.8% for the original reader.

## 5. Neural growth: a neural cellular automaton (not working yet)

`nca.py` trains a neural cellular automaton on the Lenia letters from the harvest. Every cell holds 10 numbers
(channel 0 is ink). Each step it sees its own state, its neighbours' Sobel gradients and the skeleton seed;
a 33 → 24 → 10 network adds a change, and half the cells update at random. Only cells next to ink may change.
The loss has four parts: the blurred shape and amount of ink Lenia grew from the same seed, a penalty on grey
ink, and the frozen custom reader's verdict that the result reads as the intended letter.

**Status: it does not grow yet.** In two training runs (about 12 minutes each on a laptop CPU) it learned to
leave the seed unchanged. Held-out letters still read (the skeleton itself reads), but the ink stays at 1.00×
the seed's, where Lenia grows 1.87×. The first run clamped the ink channel at 0 and 1, which blocks gradients at
exactly the values every cell starts with. The second read ink through a sigmoid instead; the cells then
changed, but never past the ink threshold. The page's runner (`ncaStep`) and the Automaton entry are in place:
**Neural growth** appears automatically once `train/nca.json` exists. Next steps: train much longer, or with
a GPU; start from Lenia's intermediate stages rather than the bare seed (teacher forcing); add a reward for ink
beyond the seed; and use a "sample pool" as in Mordvintsev et al. (2020), so the automaton learns to keep
growing from partly grown letters.

## 6. Predicting failed seeds

`failcollect.py` grows 45 alphabets with random settings and logs every growth attempt three generations in.
It records nine numbers: the score and raw margin, whether the letter reads, the acceptance rate, refusals, ink
growth, the starting score, the floor and the generation limit, plus the model. It also logs whether the
attempt ended misread, below the floor or held early (5,188 attempts, 58% failing). `fit_fail.py` fits a
logistic regression, with AUC 0.90 on held-out attempts. Rescue abandons an attempt when its predicted chance
of failure passes 0.85. On held-out attempts that catches 51% of failing attempts and wrongly drops 3.7% of good
ones, so rescue reaches a useful seed sooner.

## Rebuilding

```sh
cd train/distill
python3 harvest.py                      # 30 min: glyphs grown in the page (needs Chrome)
python3 synth.py                        # 15 min: junk, scribbles and fooling shapes
python3 teach.py --paddle rec.onnx --keys ppocr_keys_v1.txt     # 15 min: Tesseract and PaddleOCR labels
python3 mine.py --n 650 --part 0 --out mined0.npz & python3 mine.py --n 650 --part 1 --out mined1.npz; wait   # 40 min: hard negatives
python3 teach_mined.py --paddle rec.onnx --keys ppocr_keys_v1.txt
python3 train_student.py && cp student.json ../custom_reader.json
python3 evaluate.py                     # the comparison table in docs/ocr.md
python3 nca.py && cp nca.json ../nca.json
python3 failcollect.py && python3 fit_fail.py
cd ../.. && python3 build.py
```

Requirements: `pip install torch numpy pillow scikit-learn onnxruntime playwright`. You also need
Tesseract 5 with English data (`libtesseract`), and the PaddleOCR model from `vendor/paddleocr/`.

## Where to take it next

- **Bigger students, more teachers.** The student is deliberately tiny. A wider network, trained longer, could close more of the gap to the engines' combined reading (69% today). Further OCR engines could join as teachers.
- **Style-conditioned neural growth.** Several automata, one per look (stipple, coral, bulbs), or one conditioned on a style code, trained on each model's harvest.
- **Mining in rounds.** Hard negatives were mined once. Mining again against the retrained student, and repeating, should push the fooled rate lower still.
- **Growth in a worker, or WebGPU.** Wild search already runs in workers. Growth itself and the custom reader in the growth loop still run on the main thread, and could move to a worker or the GPU.
