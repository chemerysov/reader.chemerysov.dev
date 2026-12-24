import Foundation
import Testing

@testable import ReaderCore

private func folder() -> URL {
    FileManager.default.temporaryDirectory.appending(path: "reader-tests-\(UUID().uuidString)")
}

@Suite struct LibraryTests {
    @Test func keepsBooks() async throws {
        let place = folder()
        let library = Library(folder: place)
        let sections = [
            BookSection(title: "One", depth: 0, text: "# One\n\nThe first.", continued: false),
            BookSection(title: "One", depth: 0, text: "It goes on.", continued: true),
            BookSection(title: "Two", depth: 0, text: "# Two\n\nThe second.", continued: false),
        ]
        // Its pictures come in a folder, which becomes the library's.
        let pictures = folder()
        try FileManager.default.createDirectory(at: pictures, withIntermediateDirectories: true)
        try Data([1, 2, 3]).write(to: pictures.appending(path: "1.png"))
        let id = try await library.keepBook(
            title: "A book", author: "Its writer", sections: sections, pictures: pictures)
        #expect(try Data(contentsOf: library.pictures(of: id).appending(path: "1.png")) == Data([1, 2, 3]))
        #expect(!FileManager.default.fileExists(atPath: pictures.path(percentEncoded: false)))
        let entry = await library.entry(id)
        #expect(entry?.kind == .book)
        // Its parts are the sections its contents list.
        #expect(entry?.pages == 2)
        #expect(entry?.preview == "Its writer")
        await library.keepPosition(id, position: Pages.base(of: 2) + 3, progress: 0.7)

        // It is all there for a library opened anew, as after a launch.
        let again = Library(folder: place)
        guard case let .book(kept, title, position) = await again.open(id) else {
            Issue.record("The book was not kept.")
            return
        }
        #expect(kept == sections)
        #expect(title == "A book")
        #expect(position == Pages.base(of: 2) + 3)
        #expect(await again.exportTexts().contains("It goes on."))

        await again.remove(id)
        #expect(await again.open(id) == nil)
        #expect(!FileManager.default.fileExists(atPath: again.pictures(of: id).path(percentEncoded: false)))
        #expect(!FileManager.default.fileExists(atPath: place.appending(path: "books/\(id).json").path(percentEncoded: false)))
    }

    @Test func keepsTexts() async {
        let place = folder()
        let library = Library(folder: place)
        let first = await library.keepText(nil, "# A title\n\nIts first words, and more.", now: Date(timeIntervalSince1970: 100))
        let second = await library.keepText(nil, "Another text", now: Date(timeIntervalSince1970: 200))
        var list = await library.list()
        #expect(list.map(\.id) == [second, first])
        #expect(list[1].title == "A title")
        #expect(list[1].preview == "Its first words, and more.")
        #expect(list[0].preview.isEmpty)
        // A preview shows words, not the marks Markdown puts around them.
        let marked = await library.keepText(nil, "Title\n\n- **Xcode (in the background):** only if needed.\n## Next")
        #expect(await library.entry(marked)?.preview == "Xcode (in the background): only if needed. Next")
        await library.remove(marked)

        // How far a text was read stays with it while what was read stays
        // the same, and is forgotten when an edit reaches back into it.
        await library.keepPosition(first, position: 12, progress: 0.4)
        _ = await library.keepText(first, "# A title\n\nIts first words, and more. And an ending.", now: Date(timeIntervalSince1970: 300))
        list = await library.list()
        #expect(list.map(\.id) == [first, second])
        #expect(list[0].position == 12)
        _ = await library.keepText(first, "# Another title\n\nIts first words.")
        #expect(await library.entry(first)?.position == 0)
        #expect(await library.entry(first)?.title == "Another title")

        // It is all there for a library opened anew, as after a launch.
        let again = Library(folder: place)
        guard case let .text(text, position) = await again.open(first) else {
            Issue.record("The text was not kept.")
            return
        }
        #expect(text == "# Another title\n\nIts first words.")
        #expect(position == 0)
        #expect(await again.keepText(nil, "A third") == 4)

        let exported = await again.exportTexts()
        #expect(exported.contains("\"title\" : \"Another title\""))
        #expect(exported.contains("Another text"))

        await again.remove(first)
        #expect(await again.open(first) == nil)
        await again.removeAll()
        #expect(await again.list().isEmpty)
    }

    @Test func keepsSettings() throws {
        // What was stored is kept only where it still makes sense.
        let stored = """
            {"voice":{"model":"kokoro","voice":"af_bella"},"voices":{"de":{"model":"kitten-mini","voice":"lena"},
            "xx":{"model":"kokoro","voice":"af_heart"},"fr":{"model":"kokoro","voice":"gone"}},
            "language":"uk","theme":"dark","typeface":"gothic","follow":false,"readTables":"yes"}
            """
        let settings = try JSONDecoder().decode(Settings.self, from: Data(stored.utf8))
        #expect(settings.voice == VoiceRef(model: .kokoro, voice: "af_bella"))
        #expect(settings.voices == [Language("de"): VoiceRef(model: .kittenMini, voice: "lena")])
        #expect(settings.language == Language("uk"))
        #expect(settings.theme == .dark)
        #expect(settings.typeface == .sans)
        #expect(!settings.follow)
        #expect(!settings.readTables)
        #expect(settings.readCaptions)
        // And comes back as it was written.
        let again = try JSONDecoder().decode(Settings.self, from: JSONEncoder().encode(settings))
        #expect(again == settings)
        #expect(try JSONDecoder().decode(Settings.self, from: Data("{}".utf8)) == .defaults)
    }
}
