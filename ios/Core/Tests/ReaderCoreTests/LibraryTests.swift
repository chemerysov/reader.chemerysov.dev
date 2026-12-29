import Foundation
import Testing

@testable import ReaderCore

private func folder() -> URL {
    FileManager.default.temporaryDirectory.appending(path: "reader-tests-\(UUID().uuidString)")
}

@Suite struct LibraryTests {
    @Test func keepsSites() async throws {
        let place = folder()
        let library = Library(folder: place)
        let address = try #require(URL(string: "https://www.example.com/works/"))
        let id = await library.keepSite(address, title: "Works")
        #expect(await library.keepSite(address, title: "Again") == id)
        await library.keepPosition(id, position: 40, progress: 0.5, quote: "He must stay.")

        let again = Library(folder: place)
        let entry = await again.site(at: address)
        #expect(entry?.title == "Works")
        #expect(entry?.preview == "example.com")
        #expect(entry?.position == 40)
        #expect(entry?.quote == "He must stay.")
        guard case let .site(kept) = await again.open(id) else {
            Issue.record("The website was not kept.")
            return
        }
        #expect(kept == address)
        #expect(await again.exportTexts().contains("https://www.example.com/works/"))
        await again.remove(Items(entries: [id]))
        #expect(await again.site(at: address) == nil)
    }

    @Test func tellsAddresses() {
        func at(_ written: String) -> String? { Address.url(written)?.absoluteString }
        #expect(at(" example.com ") == "https://example.com")
        #expect(at("http://example.com/a?b=c#d") == "http://example.com/a?b=c#d")
        #expect(at("HTTPS://example.com") != nil)
        #expect(at("localhost") == nil)
        #expect(at("http://localhost:8021/plato/") != nil)
        for wrong in ["", "two words.com", "file:///etc/hosts", "javascript:alert(1)", "word", "end.", "https://a@b.com"] {
            #expect(at(wrong) == nil, "\(wrong)")
        }
        #expect(Address.only("example.com") == nil)
        #expect(Address.only("https://example.com\n") != nil)
        #expect(Address.only("https://example.com is a site") == nil)
        func page(_ address: String) -> String { Address.page(URL(string: address)!).absoluteString }
        #expect(page("https://example.com/a/?b=c#place") == "https://example.com/a/?b=c")
        #expect(page("https://example.com/#/a") == "https://example.com/#/a")
    }

    @Test func findsAQuoteAgain() {
        let text = "One. He stays. Two. He stays. Three."
        #expect(Quote.find("He stays.", near: 5, in: text) == 5)
        #expect(Quote.find("He stays.", near: 19, in: text) == 20)
        #expect(Quote.find("He stays.", near: 90, in: text) == 20)
        #expect(Quote.find("He leaves.", near: 5, in: text) == nil)
        #expect(Quote.find("", near: 5, in: text) == nil)
        #expect(Quote.at(20, in: text) == "He stays. Three.")
    }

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

        await again.remove(Items(entries: [id]))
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
        await library.remove(Items(entries: [marked]))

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

        await again.remove(Items(entries: [first]))
        #expect(await again.open(first) == nil)
        await again.removeAll()
        #expect(await again.list().isEmpty)
    }

    @Test func keepsFolders() async throws {
        // A library as it was kept before there were folders.
        let place = folder()
        try FileManager.default.createDirectory(at: place, withIntermediateDirectories: true)
        try Data(
            """
            {"entries":[{"id":1,"title":"Before","preview":"","length":6,"created":1000,"updated":1000,
            "progress":0.5,"kind":"text","position":3}],"nextId":2}
            """.utf8
        ).write(to: place.appending(path: "index.json"))
        let library = Library(folder: place)
        let day = Date(timeIntervalSince1970: 86_400)
        #expect(await library.list().map(\.title) == ["Before"])
        #expect(await library.entry(1)?.folder == nil)

        let novels = await library.addFolder(" Novels ", in: nil, now: day)
        let same = await library.addFolder("novels", in: nil, now: day)
        let russian = await library.addFolder("Russian", in: novels, now: day)
        var folders = await library.all().folders
        #expect(folders.directly(in: nil).map(\.name) == ["Novels", "novels 2"])
        #expect(folders.path(to: russian).map(\.name) == ["Novels", "Russian"])
        let inside = await library.keepText(nil, "Inside", folder: russian)
        #expect(await library.entry(inside)?.folder == russian)
        // An edit leaves a text where it is.
        _ = await library.keepText(inside, "Inside still", folder: nil)
        #expect(await library.entry(inside)?.folder == russian)
        // A folder that is gone holds nothing new.
        let lost = await library.keepText(nil, "Lost", folder: 99)
        #expect(await library.entry(lost)?.folder == nil)

        // A folder is not put in itself, nor in one it holds.
        await library.move(Items(entries: [1], folders: [novels]), to: russian)
        #expect(await library.entry(1)?.folder == russian)
        #expect(await library.all().folders.path(to: russian).count == 2)
        await library.renameFolder(same, "Russian")
        await library.move(Items(folders: [same]), to: novels)
        folders = await library.all().folders
        #expect(folders.directly(in: novels).map(\.name) == ["Russian", "Russian 2"])

        // It is all there for a library opened anew, and the copy names the
        // folders.
        let again = Library(folder: place)
        #expect(await again.all().folders == folders)
        #expect(await again.exportTexts().contains("\"Russian\""))

        // A folder is removed with everything in it, however deep.
        #expect(await Set(again.remove(Items(folders: [novels]))) == [1, inside])
        #expect(await again.all().folders.isEmpty)
        #expect(await again.list().map(\.id) == [lost])
        #expect(await again.open(inside) == nil)
    }

    // The same as the web app's (`src/lib/folders.test.ts`).
    @Test func ordersFolders() {
        let make = { (id: Int, name: String, parent: Int?) in
            Folder(id: id, name: name, parent: parent, created: .distantPast)
        }
        let folders = [
            make(1, "Work", nil), make(2, "Novels", nil), make(3, "Part 10", 2), make(4, "Part 2", 2),
            make(5, "Drafts", 4),
        ]
        #expect(folders.directly(in: 2).map(\.name) == ["Part 2", "Part 10"])
        #expect(folders.path(to: 5).map(\.name) == ["Novels", "Part 2", "Drafts"])
        #expect(folders.path(to: nil).isEmpty)
        #expect([make(1, "A", 2), make(2, "B", 1)].path(to: 1).count == 2)
        #expect(folders.within(2) == [2, 3, 4, 5])
        #expect(folders.within(nil).count == 5)
        #expect(folders.tree().map(\.folder.id) == [2, 4, 5, 3, 1])
        #expect(folders.tree().map(\.depth) == [0, 1, 2, 1, 0])
        #expect(folders.freeName("  New   folder ", in: nil) == "New folder")
        #expect(folders.freeName("novels", in: nil) == "novels 2")
        #expect((folders + [make(6, "Novels 2", nil)]).freeName("Novels", in: nil) == "Novels 3")
        #expect(folders.freeName("Novels", in: 2) == "Novels")
        #expect(folders.freeName("Novels", in: nil, own: 2) == "Novels")
        #expect(!folders.canMove(2, to: 2))
        #expect(!folders.canMove(2, to: 5))
        #expect(folders.canMove(5, to: 1))
        #expect(folders.canMove(5, to: nil))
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
        #expect(settings.readTables)
        #expect(settings.readCaptions)
        // And comes back as it was written.
        let again = try JSONDecoder().decode(Settings.self, from: JSONEncoder().encode(settings))
        #expect(again == settings)
        #expect(try JSONDecoder().decode(Settings.self, from: Data("{}".utf8)) == .defaults)
    }
}
