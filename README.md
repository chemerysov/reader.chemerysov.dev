# reader.chemerysov.dev

Reads text aloud in the browser, at https://reader.chemerysov.dev.

Reader is a wrapper for local text-to-speech models. Kokoro, Kitten TTS 2 and Supertonic 3 run in the browser on ONNX Runtime Web, so the text never leaves the device. The first reading downloads the chosen model from Hugging Face (23 MB to 399 MB), and the browser keeps it, along with the settings and a library of the texts read, in folders of the reader's making.

Books and documents are made into Markdown in the browser by `src/import/`: EPUB, Kindle (MOBI, AZW3), FictionBook, Word (DOCX, DOC), OpenDocument, RTF, PowerPoint, HTML and saved web pages, email, subtitles, and plain text in any encoding. A long one is kept as a book and shown a section at a time. Their pictures are kept with them and drawn where they stand. A picture of a page is read as a scanned page of a PDF is.

PDFs are opened with PDF.js and shown as their pages. Where a PDF carries its own structure, that gives the parts of a page and their reading order. Otherwise PP-DocLayoutV4 tells them, and PP-OCR recognises the text of scanned pages; both run in the browser too, downloaded from Hugging Face when a PDF first needs them (137 MB and 31 MB). A table is read row by row, each cell after the name of its column; its rows and columns are told from the white space between them, so it needs no drawn borders.

## Development

Requires pnpm 12, which runs the Node.js and pnpm versions `package.json` names, downloading them if needed.

    pnpm install
    pnpm dev

The site runs at http://localhost:8011, with the app at `/app/`.

eSpeak NG, which turns text into phonemes, is committed as built (`src/speech/espeak/` and `public/espeak-ng-data/`); `tools/espeak/build.sh` builds it again.

The landing page can be listened to. Its recording, `public/narration/landing.mp3`, is AI-generated speech (Kokoro, voice Heart) made by `node tools/narrate.mjs`, which is run again when the page's text changes.

## iOS

`ios/` holds the same reader as an app for the iPhone and iPad, in Swift. The models, their files and eSpeak NG's data are the web app's own; the speech, the player and the page layout are ported from it, and `ios/Core/` tests them against what the web app's code makes of the same texts. The importers are not ported: the app runs the web app's own, built into one script, in JavaScriptCore. A website opened in the app is read on its own page, by the browser extension's code (`extension/src/in-app.tsx`).

Requires Xcode 27, cmake and python3. Once, to build eSpeak NG and ONNX Runtime (the second takes about half an hour):

    cd ios
    ./tools/espeak.sh
    ./tools/onnxruntime.sh

Then open `ios/Reader.xcodeproj`, or run the tests of everything that is not a screen:

    cd ios/Core
    swift test

`node ./ios/tools/export.mjs`, from the repository's root, writes the voice catalog, the importers' script, the script for websites and the tests' fixtures again after a change to `src/speech/`, `src/import/`, `src/pdf/` or `extension/src/`. `ios/project.yml` is the source of the Xcode project (`xcodegen generate`).

## Browser extension

`extension/` holds an extension for Chrome that reads the page in the tab aloud, with the app's own voices, bar, keys and highlights. It does nothing in a page until its toolbar button is pressed, and is not in the Chrome Web Store.

    pnpm build:extension

Then, at `chrome://extensions`, switch on Developer mode and load `extension/dist/` with Load unpacked. `node test/extension.mjs` checks the build.

`pnpm pack:extension` builds it into a zip file for the Chrome Web Store, from a commit that is pushed. `extension/store/` holds the store's texts and pictures, which `node extension/tools/pictures.mjs` makes.

The speech is made and played in one page of the extension that is out of sight, for every tab. The script put into a page finds the text of its article, leaves out what `src/import/` leaves out of a saved page, and draws the bar in a frame of its own.

## Use of AI

Development of this repository is assisted by Claude, an AI model developed by Anthropic. Commits containing AI-generated code or text end with an `Assisted-by` trailer.

## License

Copyright (C) 2026 Andrii Chemerysov

Licensed under the GNU General Public License, version 3 or (at your option) any later version. See [LICENSE](LICENSE).
