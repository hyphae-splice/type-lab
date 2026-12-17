# Training the neural reader

The page's neural reader is a small multilayer perceptron whose int8 weights are embedded in
`index.html` from `train/model.json`. This page explains how to rebuild it, and how the bundled
skeleton fonts are made.

## Requirements

Python 3.10 or later, with:

```sh
pip install numpy pillow scikit-image scipy scikit-learn fonttools
```

You also need font files to train on. `train/fonts.json` lists the 214 files used for the shipped
model. They come from a Debian system's font packages: Latin Modern, Inter, TeX Gyre, DejaVu,
GNU FreeFont, Liberation, Carlito and Caladea, Unifont, a few Google Fonts (including Poppins),
TLWG and WenQuanYi. Edit the list to point at
the fonts you have; any mix of TrueType and OpenType files works.

## Steps

Run these from the `train/` folder.

1. **Generate data:** `python3 gen.py`
   - Renders the 62 letters and digits of every font at a 30 px em on a 32 × 40 grid, thins them to skeletons, and grows them with Life-like rules, Lenia and Gray–Scott inside a distance band, as the page does.
   - Adds degraded copies (thickening, thinning, flipped cells near the ink, small shifts) and a "not a letter" class: two letters overlaid, random blobs, and random strokes.
   - Turns each glyph into the page's blurred 16 × 20 feature map.
   - Splits by font: one seventh of the fonts are held out for validation and listed in `val_fonts.json`.
   - Writes `train.npz` and `val.npz`. This takes a while; it uses two processes.
2. **Train:** `python3 fit.py`
   - Fits a scikit-learn `MLPClassifier` with layers 320 → 256 → 128 → 63 (ReLU, Adam, 35 epochs).
   - Prints validation accuracy, raw and with lookalikes merged.
   - Saves `mlp.pkl`.
3. **Export:** `python3 export.py`
   - Quantises each layer to int8 with one scale per output column.
   - Checks the quantised model's validation accuracy.
   - Writes `model.json` (base64 weights with the layer shapes and the input scale), plus a few parity vectors.
4. **Rebuild the page:** from the repo root, `python3 build.py`.

The shipped model reaches about 92% accuracy on the held-out fonts with lookalikes merged.

## Matching the page

The reader only works if training features match the page's features exactly:

- Same grid, baseline and pooling: the page pools any grid down to 16 × 20 (`PF = W/16`).
- Same blur and scale: features are multiplied by 17.9 before the network, in both `fit.py` and the page (`NN_SCALE`).
- Same class order: `ABC…Zabc…z0…9`, then the "not a letter" class.

`export.py` saves `parity_x.npy` and `parity_p.npy` (inputs and expected outputs). To check a port,
feed the inputs through the page's `nnProbs` and compare.

## Skeleton fonts

`python3 subset_seeds.py` builds `seed_fonts.json` from the fonts listed in `fonts.json`:

- Subsets each skeleton font to the page's character set.
- Removes hinting and layout tables.
- Renames each one "ATL Seed <style>", keeping the original copyright notice in name ID 0.
- Stores it base64-encoded with its source name and licence.

To add a skeleton, add a row to `SRC` in `subset_seeds.py`, rerun it, and rebuild. Make sure the
font's licence allows redistribution and modification, and add it to `THIRD_PARTY_NOTICES.md`.

## Distillation

The custom reader, pair reader and seed-failure predictor are trained by the pipeline in `train/distill/`; see [Distillation](distillation.md).
