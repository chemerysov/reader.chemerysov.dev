import Foundation
import Testing

@testable import ReaderCore

// The files the web app's importers are tested on, and what the web app
// makes of each (`test/fixtures/import/`): the app must make the same.
private let fixtures = URL(filePath: #filePath)
    .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    .deletingLastPathComponent().deletingLastPathComponent()
    .appending(path: "test/fixtures/import")

private func read(_ name: String) throws -> Data {
    try Data(contentsOf: fixtures.appending(path: name))
}

private func expected(_ name: String) throws -> String {
    try String(contentsOf: fixtures.appending(path: "expected/\(name)"), encoding: .utf8)
}

@Suite struct ImportTests {
    @Test func everyKindOpensAsTheWebAppOpensIt() throws {
        let names = try FileManager.default.contentsOfDirectory(atPath: fixtures.path(percentEncoded: false))
            .filter { $0.contains(".") && $0 != "locked.epub" && $0 != "lamp.png" }.sorted()
        #expect(names.count > 20)
        for name in names {
            let opened = try Importer.open(try read(name), name: name)
            guard case let .text(text) = opened else {
                Issue.record("\(name) did not open as a text")
                continue
            }
            #expect(text + "\n" == (try expected("\(name).md")), "\(name)")
        }
    }

    @Test func aLongDocumentOpensAsABook() throws {
        struct Book: Decodable {
            let title: String
            let author: String?
            let language: String?
            let sections: [BookSection]
        }
        for name in ["lamp.epub", "lamp.mobi", "lamp.docx", "lamp.fb2"] {
            let wanted = try JSONDecoder().decode(Book.self, from: Data(try expected("\(name).book.json").utf8))
            let opened = try Importer.open(try read(name), name: name, longest: 300)
            #expect(
                opened
                    == .book(
                        title: wanted.title, author: wanted.author, language: wanted.language,
                        sections: wanted.sections), "\(name)")
        }
    }

    @Test func picturesAreWrittenOutAsTheyAreInTheFile() throws {
        let picture = try read("lamp.png")
        for name in ["lamp.epub", "lamp.fb2", "lamp.pptx", "lamp.mhtml", "source.html", "lamp.docx", "lamp.mobi"] {
            let folder = FileManager.default.temporaryDirectory.appending(path: "reader-pictures-\(UUID().uuidString)")
            defer { try? FileManager.default.removeItem(at: folder) }
            let opened = try Importer.open(try read(name), name: name, pictures: folder)
            guard case let .text(text) = opened else {
                Issue.record("\(name) did not open as a text")
                continue
            }
            let files = try FileManager.default.contentsOfDirectory(atPath: folder.path(percentEncoded: false)).sorted()
            // Every picture the text names is there, and nothing else.
            let named = Set(Pattern(#"\]\(picture:([\w.]+)#"#).matches(in: text).map {
                (text as NSString).substring(with: $0.range(at: 1))
            })
            #expect(Set(files) == named, "\(name)")
            #expect(!files.isEmpty, "\(name)")
            // The same bytes, where no program wrote the picture out anew.
            if !["lamp.docx", "lamp.mobi"].contains(name) {
                #expect(try Data(contentsOf: folder.appending(path: "1.png")) == picture, "\(name)")
            }
        }
        // A file with no pictures makes no folder.
        let none = FileManager.default.temporaryDirectory.appending(path: "reader-pictures-\(UUID().uuidString)")
        _ = try Importer.open(try read("lamp.srt"), name: "lamp.srt", pictures: none)
        #expect(!FileManager.default.fileExists(atPath: none.path(percentEncoded: false)))
    }

    @Test func aPictureInATextIsItsPlaceAndItsDescription() {
        let document = TextDocument(
            "![](picture:1.jpg#600x400)\n\n# A book\n\nWords, ![a sign](picture:2.png#20x20) and more.")
        #expect(document.spoken == "A book\nWords, a sign and more.")
        let pictures = document.blocks.flatMap(\.inlines).compactMap(\.picture)
        #expect(pictures.map(\.name) == ["1.jpg", "2.png"])
        #expect(pictures.map(\.width) == [600, 20])
        #expect(Picture("cat.png") == nil)
        #expect(Picture("picture:../x#1x1") == nil)
    }

    @Test func whatCannotBeOpenedSaysWhy() throws {
        #expect(throws: ImportError(message: "This book is copy-protected by its seller, so only the seller's app can open it.")) {
            try Importer.open(try read("locked.epub"), name: "locked.epub")
        }
        #expect(throws: ImportError(message: "Reader cannot open this kind of file.")) {
            try Importer.open(Data([0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 1, 2]), name: "data.bin")
        }
    }

    @Test func aPdfAndAPictureAreToldApart() throws {
        #expect(try Importer.open(Data("%PDF-1.7\n".utf8), name: "paper") == .pdf)
        #expect(try Importer.open(Data([0xff, 0xd8, 0xff, 0xe0, 0, 16]), name: "photo") == .picture)
    }

    @Test func textIsReadInTheEncodingItWasSavedIn() {
        let cyrillic = Data([0xd9, 0xee, 0xe2, 0xe5])
        #expect(Importer.decode(cyrillic, "windows-1251", fatal: false) == "Щове")
        #expect(Importer.decode(cyrillic, "cp1251", fatal: false) == "Щове")
        #expect(Importer.decode(cyrillic, "utf-8", fatal: true) == nil)
        #expect(Importer.decode(Data([0xe9]), "ISO-8859-1", fatal: false) == "é")
        #expect(Importer.decode(Data([0x93, 0x94]), "latin1", fatal: false) == "“”")
        #expect(Importer.decode(cyrillic, "no-such-encoding", fatal: false) == nil)
    }

    @Test func aBookIsReadSectionAfterSection() async throws {
        let sections = [
            BookSection(title: "One", depth: 0, text: "# One\n\nThe first section. It has two sentences.", continued: false),
            BookSection(title: "Two", depth: 0, text: "# Two\n\nThe second section.", continued: false),
            BookSection(title: "Two", depth: 0, text: "It goes on here.", continued: true),
        ]
        let book = await BookDocument(sections: sections, id: nil)
        #expect(await book.end == Pages.base(of: 3))
        #expect(await book.spoken(1) == "Two\nThe second section.")
        #expect(await book.contents.map(\.section) == [0, 1])
        #expect(await book.share(0) == 0)
        let half = await book.share(Pages.base(of: 1))
        #expect(half > 0.4 && half < 0.6)
    }
}

// How long a file of the reader's own takes: READER_OPEN=<file> swift test
// --filter timesAFile
@Test func timesAFile() throws {
    guard let path = ProcessInfo.processInfo.environment["READER_OPEN"] else { return }
    let data = try Data(contentsOf: URL(filePath: path))
    let began = ContinuousClock.now
    let opened = try Importer.open(data, name: URL(filePath: path).lastPathComponent)
    if case let .book(title, _, _, sections) = opened {
        print("OPENED \(title): \(sections.count) sections in \(ContinuousClock.now - began)")
    } else {
        print("OPENED in \(ContinuousClock.now - began)")
    }
}
