import ReaderCore
import SwiftUI
import UniformTypeIdentifiers

/// The texts kept on this device, to open, start anew or remove.
struct LibraryView: View {
    @Environment(AppModel.self) private var model
    @State private var query = ""
    @State private var picking = false
    @State private var removing: Entry?

    private var shown: [Entry] {
        let wanted = query.trimmed().lowercased()
        return (model.entries ?? []).filter { entry in
            wanted.isEmpty || entry.title.lowercased().contains(wanted)
                || entry.preview.lowercased().contains(wanted)
        }
    }

    var body: some View {
        Group {
            if let entries = model.entries, entries.isEmpty {
                empty
            } else {
                list
            }
        }
        .navigationTitle("Library")
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Button("Settings", systemImage: "gearshape") { model.path = [.settings] }
            }
            ToolbarItemGroup(placement: .topBarTrailing) {
                Button("Open a file", systemImage: "folder") { picking = true }
                    .keyboardShortcut("o", modifiers: [])
                Button("New text", systemImage: "plus") { model.newText() }
            }
        }
        .fileImporter(isPresented: $picking, allowedContentTypes: opens) { result in
            if case let .success(file) = result { model.openFile(file) }
        }
        // A file dropped on the library is opened, and so is text.
        .dropDestination(for: Dropped.self) { items, _ in
            guard let item = items.first else { return false }
            switch item {
            case let .file(url): model.openFile(url)
            case let .text(text):
                model.show(text, nil, 0)
                model.editing = false
            }
            return true
        }
        .overlay {
            if model.opening { ProgressView().controlSize(.large) }
        }
        // Asked in words of its own, with the text's name under them: a
        // name put inside the question reads as part of it.
        .alert(
            removing?.kind == .pdf
                ? "Remove this PDF?" : removing?.kind == .book ? "Remove this book?" : "Remove this text?",
            isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
            presenting: removing
        ) { entry in
            Button("Remove", role: .destructive) { model.remove(entry.id) }
            Button("Keep", role: .cancel) {}
        } message: { entry in
            Text(entry.title)
        }
    }

    private var list: some View {
        List {
            if let problem = model.problem {
                Text(problem).font(.subheadline).foregroundStyle(.red)
                    .listRowSeparator(.hidden)
            }
            // What is open and not kept yet, or not listed, leads back to it.
            if model.hasText, model.entry == nil, let title = model.title {
                Button {
                    model.path = [.text]
                } label: {
                    Label(title, systemImage: "doc.text").lineLimit(1)
                }
            }
            ForEach(shown) { entry in
                Button {
                    model.open(entry.id)
                } label: {
                    Row(entry: entry, current: entry.id == model.entry)
                }
                .swipeActions {
                    Button("Remove", systemImage: "trash", role: .destructive) { removing = entry }
                }
                .contextMenu {
                    Button("Remove", systemImage: "trash", role: .destructive) { removing = entry }
                }
                .listRowBackground(entry.id == model.entry ? Color.accent.opacity(0.06) : nil)
            }
            if model.entries != nil, !shown.isEmpty || !query.isEmpty {
                pasteRow
            }
            if let entries = model.entries, !entries.isEmpty, shown.isEmpty {
                Text("No text matches").font(.subheadline).foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity).padding(.vertical, 48)
                    .listRowSeparator(.hidden)
            }
        }
        .listStyle(.plain)
        .searchable(text: $query, prompt: "Search")
    }

    // Text on the clipboard becomes a new text with one press.
    private var pasteRow: some View {
        PasteButton(payloadType: String.self) { strings in
            if let text = strings.first, !text.trimmed().isEmpty {
                model.show(text, nil, 0)
                model.editing = false
            }
        }
        .labelStyle(.titleAndIcon)
        .listRowSeparator(.hidden)
        .frame(maxWidth: .infinity)
        .padding(.vertical, 8)
    }

    // The whole of an empty library takes a file, picked or dropped.
    private var empty: some View {
        VStack(spacing: 16) {
            if let problem = model.problem {
                Text(problem).font(.subheadline).foregroundStyle(.red)
            }
            Button {
                picking = true
            } label: {
                VStack(spacing: 10) {
                    Image(systemName: "arrow.up.doc").font(.largeTitle).foregroundStyle(.secondary)
                    Text("Paste text, or open a file")
                    Text("Books, documents, web pages, PDFs, pictures of a page")
                        .font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
                }
                .frame(maxWidth: .infinity, minHeight: 220)
                .overlay {
                    RoundedRectangle(cornerRadius: 16)
                        .strokeBorder(.quaternary, style: StrokeStyle(lineWidth: 1.5, dash: [6, 5]))
                }
            }
            .buttonStyle(.plain)
            pasteRow
        }
        .padding(24)
        .frame(maxWidth: 560)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// What can be dropped on the library: a file, or text.
enum Dropped: Transferable {
    case file(URL)
    case text(String)

    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(importedContentType: .data) { received in
            // The file is the sender's only until this returns.
            let copy = URL.temporaryDirectory.appending(path: received.file.lastPathComponent)
            try? FileManager.default.removeItem(at: copy)
            try FileManager.default.copyItem(at: received.file, to: copy)
            return .file(copy)
        }
        ProxyRepresentation { Dropped.text($0) }
    }
}

private struct Row: View {
    let entry: Entry
    let current: Bool

    var body: some View {
        HStack(spacing: 12) {
            Ring(read: entry.progress)
            VStack(alignment: .leading, spacing: 2) {
                Text(entry.title).font(.body.weight(.medium)).lineLimit(1)
                if entry.kind == .pdf {
                    let pages = entry.pages ?? 0
                    Label("PDF, \(pages) \(pages == 1 ? "page" : "pages")", systemImage: "doc.richtext")
                        .labelStyle(.titleAndIcon).font(.footnote).foregroundStyle(.secondary)
                } else if entry.kind == .book {
                    let parts = entry.pages ?? 0
                    Label(
                        "\(entry.preview.isEmpty ? "" : "\(entry.preview), ")\(parts) \(parts == 1 ? "part" : "parts")",
                        systemImage: "book"
                    )
                    .labelStyle(.titleAndIcon).font(.footnote).foregroundStyle(.secondary).lineLimit(1)
                } else if !entry.preview.isEmpty {
                    Text(entry.preview).font(.footnote).foregroundStyle(.secondary).lineLimit(1)
                }
                Text(when(entry.updated)).font(.footnote).foregroundStyle(.secondary).monospacedDigit()
            }
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(current ? .isSelected : [])
    }

    private func when(_ date: Date) -> String {
        let calendar = Calendar.current
        if calendar.isDateInToday(date) { return date.formatted(date: .omitted, time: .shortened) }
        return calendar.isDate(date, equalTo: .now, toGranularity: .year)
            ? date.formatted(.dateTime.day().month(.abbreviated))
            : date.formatted(.dateTime.day().month(.abbreviated).year())
    }
}

/// How much of a text was read, as a ring that fills.
private struct Ring: View {
    let read: Double

    var body: some View {
        ZStack {
            Circle().stroke(.quaternary, lineWidth: 2.5)
            if read > 0 {
                Circle().trim(from: 0, to: read)
                    .stroke(Color.accent, style: StrokeStyle(lineWidth: 2.5, lineCap: .round))
                    .rotationEffect(.degrees(-90))
            }
        }
        .frame(width: 18, height: 18)
        .accessibilityLabel("\(Int((read * 100).rounded()))% read")
    }
}
