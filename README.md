# reader.chemerysov.dev

Reads text aloud in the browser, at https://reader.chemerysov.dev.

Reader is a wrapper for local text-to-speech models. Kokoro, Kitten TTS 2 and Supertonic 3 run in the browser on ONNX Runtime Web, so the text never leaves the device. The first reading downloads the chosen model from Hugging Face (23 MB to 399 MB), and the browser keeps it, along with the texts read and the settings.

PDFs are opened with PDF.js and shown as their pages. PP-DocLayoutV4 tells the parts of a page and their reading order, and PP-OCR recognises the text of scanned pages; both run in the browser too, downloaded from Hugging Face when a PDF first needs them (137 MB and 31 MB).

## Development

Requires pnpm 12, which runs the Node.js and pnpm versions `package.json` names, downloading them if needed.

    pnpm install
    pnpm dev

The site runs at http://localhost:8011, with the app at `/app/`.

eSpeak NG, which turns text into phonemes, is committed as built (`src/speech/espeak/` and `public/espeak-ng-data/`); `tools/espeak/build.sh` builds it again.

The landing page can be listened to. Its recording, `public/narration/landing.mp3`, is AI-generated speech (Kokoro, voice Heart) made by `node tools/narrate.mjs`, which is run again when the page's text changes.

## iOS

`ios/` holds the same reader as an app for the iPhone and iPad, in Swift. The models, their files and eSpeak NG's data are the web app's own; the speech, the player and the page layout are ported from it, and `ios/Core/` tests them against what the web app's code makes of the same texts.

Requires Xcode 27, cmake and python3. Once, to build eSpeak NG and ONNX Runtime (the second takes about half an hour):

    cd ios
    ./tools/espeak.sh
    ./tools/onnxruntime.sh

Then open `ios/Reader.xcodeproj`, or run the tests of everything that is not a screen:

    cd ios/Core
    swift test

`node ./ios/tools/export.mjs`, from the repository's root, writes the voice catalog and the tests' fixtures again after a change to `src/speech/`. `ios/project.yml` is the source of the Xcode project (`xcodegen generate`).

## Use of AI

Development of this repository is assisted by Claude, an AI model developed by Anthropic. Commits containing AI-generated code or text end with an `Assisted-by` trailer.

## License

Copyright (C) 2026 Andrii Chemerysov

Licensed under the GNU General Public License, version 3 or (at your option) any later version. See [LICENSE](LICENSE).
