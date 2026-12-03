# Tesseract.js (the in-app scan reader)

Copied from npm, unchanged, so the app needs no CDN and works offline:

| Here | From |
| --- | --- |
| `tesseract.min.js`, `worker.min.js`, `LICENSE.md` | `tesseract.js@7.0.0` (`dist/`), Apache-2.0 |
| `core/tesseract-core-*-lstm.wasm.js`, `core/LICENSE` | `tesseract.js-core@7.0.0`, Apache-2.0 |
| `lang/eng.traineddata.gz` | `@tesseract.js-data/eng@1.0.0` (`4.0.0_best_int`), from Tesseract's `tessdata`, Apache-2.0 |

Only the LSTM cores are here (the app uses `OEM.LSTM_ONLY`). Tesseract.js picks one of the three
for the device: relaxed SIMD, then SIMD, then plain (older iPads). Each device downloads only that one.

To update: `npm pack` those packages, copy the same files, bump `OCR_CACHE` in `sw.js`, and
run `node tests/run.mjs` (`12-ocr-engine` reads a line of text with them).
