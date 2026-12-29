import ReaderCore
import SwiftUI
import UniformTypeIdentifiers

/// A line of the library: a kept text, or a folder with how much is in it.
enum Item: Identifiable, Equatable {
    case folder(Folder, count: Int)
    case entry(Entry)

    var id: String {
        switch self {
        case let .folder(folder, _): "folder-\(folder.id)"
        case let .entry(entry): "text-\(entry.id)"
        }
    }

    var name: String {
        switch self {
        case let .folder(folder, _): folder.name
        case let .entry(entry): entry.title
        }
    }

    /// The folder it is in, or nil at the library's top.
    var parent: Int? {
        switch self {
        case let .folder(folder, _): folder.parent
        case let .entry(entry): entry.folder
        }
    }
}

extension [Item] {
    var items: Items {
        reduce(into: Items()) { items, item in
            switch item {
            case let .folder(folder, _): items.folders.append(folder.id)
            case let .entry(entry): items.entries.append(entry.id)
            }
        }
    }
}

/// The texts kept on this device and their folders, to open, start anew, put
/// in order or remove: one folder of them, or the library's top.
struct LibraryView: View {
    @Environment(AppModel.self) private var model
    let folder: Int?
    @State private var query = ""
    @State private var picking = false
    @State private var editing = EditMode.inactive
    @State private var selected: Set<String> = []
    @State private var removing: [Item] = []
    @State private var moving: Moving?
    @State private var naming: Naming?
    @State private var name = ""
    @State private var visiting = false
    @State private var address = ""

    /// What is being moved, while the folders are shown to choose from.
    struct Moving: Identifiable {
        let id = UUID()
        let items: [Item]
    }

    /// A folder being made or renamed.
    private enum Naming: Equatable {
        case new
        case rename(Folder)
    }

    private var here: Folder? { model.folders.first { $0.id == folder } }

    private var shown: [Item] {
        let wanted = query.trimmed().lowercased()
        let entries = model.entries ?? []
        let folders = model.folders
        let line = { (each: Folder) in
            Item.folder(
                each,
                count: folders.count { $0.parent == each.id } + entries.count { $0.folder == each.id })
        }
        guard !wanted.isEmpty else {
            return folders.directly(in: folder).map(line)
                + entries.filter { $0.folder == folder }.map(Item.entry)
        }
        // A search looks in the folders of this one too.
        let inside = folders.within(folder)
        return folders.tree(in: folder).map(\.folder).filter { $0.name.lowercased().contains(wanted) }.map(line)
            + entries.filter { entry in
                (folder == nil || entry.folder.map(inside.contains) == true)
                    && (entry.title.lowercased().contains(wanted) || entry.preview.lowercased().contains(wanted))
            }.map(Item.entry)
    }

    // Only what is in sight can be acted on.
    private var chosen: [Item] { shown.filter { selected.contains($0.id) } }

    var body: some View {
        Group {
            if model.entries != nil, shown.isEmpty, query.isEmpty, model.adding == nil {
                empty
            } else {
                list
            }
        }
        .navigationTitle(here?.name ?? "Library")
        .navigationBarBackButtonHidden(editing.isEditing)
        .toolbar { toolbar }
        .environment(\.editMode, $editing)
        .fileImporter(isPresented: $picking, allowedContentTypes: opens, allowsMultipleSelection: true) { result in
            if case let .success(files) = result { model.openFiles(files) }
        }
        // Files dropped on the library are opened, and so is text.
        .dropDestination(for: Dropped.self) { items, _ in
            let files = items.compactMap { if case let .file(url) = $0 { url } else { nil } }
            if !files.isEmpty {
                model.openFiles(files)
            } else if case let .text(text) = items.first {
                model.take(text)
            }
            return !items.isEmpty
        }
        .overlay {
            if model.opening { ProgressView().controlSize(.large) }
        }
        .sheet(item: $moving) { moving in
            MoveSheet(items: moving.items, from: folder) { finish() }
        }
        // Asked in words of its own, with the names under them: a name put
        // inside the question reads as part of it.
        .alert(
            question, isPresented: Binding(get: { !removing.isEmpty }, set: { if !$0 { removing = [] } }),
            presenting: removing.isEmpty ? nil : removing
        ) { items in
            Button("Remove", role: .destructive) {
                model.remove(items.items)
                finish()
            }
            Button("Remove and don’t ask again", role: .destructive) {
                model.settings.settings.askRemove = false
                model.remove(items.items)
                finish()
            }
            Button("Keep", role: .cancel) {}
        } message: { items in
            Text(loss(of: items))
        }
        .alert(
            naming == .new ? "New folder" : "Rename folder",
            isPresented: Binding(get: { naming != nil }, set: { if !$0 { naming = nil } }),
            presenting: naming
        ) { asked in
            TextField("Name", text: $name)
            Button(asked == .new ? "Create" : "Rename") {
                guard !name.trimmed().isEmpty else { return }
                switch asked {
                case .new: model.addFolder(name, in: folder)
                case let .rename(folder): model.renameFolder(folder.id, name)
                }
            }
            Button("Cancel", role: .cancel) {}
        }
        .alert("Open website", isPresented: $visiting) {
            TextField("example.com", text: $address)
                .keyboardType(.URL)
                .textContentType(.URL)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            Button("Open") {
                if let url = Address.url(address) { model.openSite(url, isWhole: Address.only(address) != nil) }
            }
            .disabled(Address.url(address) == nil)
            Button("Cancel", role: .cancel) {}
        }
        // The keys of the library, on a keyboard.
        .background { keys }
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        if editing.isEditing {
            ToolbarItem(placement: .topBarLeading) {
                Button(chosen.count == shown.count ? "Select none" : "Select all") {
                    selected = chosen.count == shown.count ? [] : Set(shown.map(\.id))
                }
                .keyboardShortcut("a", modifiers: .command)
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button("Done") { finish() }.fontWeight(.semibold)
                    .keyboardShortcut(.escape, modifiers: [])
            }
            ToolbarItem(placement: .bottomBar) {
                Button("Move", systemImage: "folder") { moving = Moving(items: chosen) }
                    .labelStyle(.titleOnly)
                    .disabled(chosen.isEmpty)
                    .keyboardShortcut("m", modifiers: [])
            }
            ToolbarSpacer(.flexible, placement: .bottomBar)
            ToolbarItem(placement: .bottomBar) {
                Text("\(chosen.count) selected").font(.subheadline).monospacedDigit().fixedSize()
                    .padding(.horizontal, 8)
            }
            ToolbarSpacer(.flexible, placement: .bottomBar)
            ToolbarItem(placement: .bottomBar) {
                Button("Remove", systemImage: "trash", role: .destructive) { remove(chosen) }
                    .labelStyle(.titleOnly).tint(.red)
                    .disabled(chosen.isEmpty)
                    .keyboardShortcut(.delete, modifiers: [])
            }
        } else {
            if folder == nil {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Settings", systemImage: "gearshape") { model.path.append(.settings) }
                }
            }
            if !shown.isEmpty {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Select") { withAnimation { editing = .active } }
                }
                ToolbarSpacer(.fixed, placement: .topBarTrailing)
            }
            ToolbarItem(placement: .topBarTrailing) {
                Menu("Add", systemImage: "plus") {
                    Button("New text", systemImage: "square.and.pencil") { model.newText() }
                    Button("Open files", systemImage: "arrow.up.doc") { picking = true }
                    Button("Open website", systemImage: "globe") { visit() }
                    Button("New folder", systemImage: "folder.badge.plus") { ask(.new) }
                }
            }
        }
    }

    private var keys: some View {
        Group {
            Button("Open files") { picking = true }.keyboardShortcut("o", modifiers: [])
            Button("Open website") { visit() }.keyboardShortcut("w", modifiers: [])
            Button("New folder") { ask(.new) }.keyboardShortcut("n", modifiers: .shift)
            Button("Select") {
                if editing.isEditing { finish() } else { withAnimation { editing = .active } }
            }
            .keyboardShortcut("x", modifiers: [])
        }
        .hidden()
    }

    private func visit() {
        address = ""
        visiting = true
    }

    private func ask(_ asked: Naming) {
        if case let .rename(folder) = asked { name = folder.name } else { name = "" }
        naming = asked
    }

    /// Ends the selecting.
    private func finish() {
        withAnimation { editing = .inactive }
        selected = []
    }

    /// Asks first, unless the reader asked not to be asked again.
    private func remove(_ items: [Item]) {
        if model.settings.settings.askRemove {
            removing = items
        } else {
            model.remove(items.items)
            finish()
        }
    }

    private var question: String {
        guard removing.count == 1, let first = removing.first else { return "Remove \(removing.count) items?" }
        switch first {
        case .folder: return "Remove this folder?"
        case let .entry(entry):
            switch entry.kind {
            case .pdf: return "Remove this PDF?"
            case .book: return "Remove this book?"
            case .site: return "Remove this website?"
            case .text: return "Remove this text?"
            }
        }
    }

    /// What a removal removes: the names, and the texts that go with folders.
    private func loss(of items: [Item]) -> String {
        let gone = items.items.folders.reduce(into: Set<Int>()) { $0.formUnion(model.folders.within($1)) }
        let inside = (model.entries ?? []).count { $0.folder.map(gone.contains) == true }
        let texts = "\(inside) \(inside == 1 ? "text" : "texts")"
        if items.count == 1, let first = items.first {
            return inside == 0 ? first.name : "\(first.name), and \(texts) in it"
        }
        let names = items.map(\.name)
        let listed =
            names.prefix(3).joined(separator: ", ") + (names.count > 3 ? " and \(names.count - 3) more" : "")
        return inside == 0 ? listed : "\(listed), and \(texts) in the folders"
    }

    private var list: some View {
        List(selection: $selected) {
            if let adding = model.adding {
                HStack(spacing: 10) {
                    ProgressView()
                    Text("Adding \(min(adding.done + 1, adding.of)) of \(adding.of)").monospacedDigit()
                }
                .font(.subheadline).foregroundStyle(Color.quiet)
                .listRowSeparator(.hidden).selectionDisabled()
            }
            if let problem = model.problem {
                Text(problem).font(.subheadline).foregroundStyle(.red)
                    .listRowSeparator(.hidden).selectionDisabled()
            }
            // What is open and not kept yet, or not listed, leads back to it.
            if folder == nil, !editing.isEditing, model.hasText, model.entry == nil, let title = model.title {
                Button {
                    model.showText()
                } label: {
                    Label(title, systemImage: "doc.text").lineLimit(1)
                }
                .selectionDisabled()
            }
            ForEach(shown) { item in
                line(item)
                    .swipeActions {
                        Button("Remove", systemImage: "trash", role: .destructive) { remove([item]) }
                        Button("Move", systemImage: "folder") { moving = Moving(items: [item]) }.tint(.indigo)
                    }
                    .contextMenu {
                        if case let .folder(folder, _) = item {
                            Button("Rename", systemImage: "pencil") { ask(.rename(folder)) }
                        }
                        Button("Move", systemImage: "folder") { moving = Moving(items: [item]) }
                        Button("Remove", systemImage: "trash", role: .destructive) { remove([item]) }
                    }
                    .listRowBackground(background(of: item))
            }
            if model.entries != nil, !editing.isEditing {
                if !shown.isEmpty {
                    pasteRow.selectionDisabled()
                } else if !query.isEmpty {
                    Text("Nothing matches").font(.subheadline).foregroundStyle(Color.quiet)
                        .frame(maxWidth: .infinity).padding(.vertical, 48)
                        .listRowSeparator(.hidden).selectionDisabled()
                }
            }
        }
        .listStyle(.plain)
        // The mark of a selected line is white.
        .tint(editing.isEditing ? .on : .accent)
        .searchable(text: $query, prompt: "Search")
    }

    private func background(of item: Item) -> Color? {
        if editing.isEditing { return selected.contains(item.id) ? .accent.opacity(0.26) : nil }
        return isOpen(item) ? .accent.opacity(0.13) : nil
    }

    private func isOpen(_ item: Item) -> Bool {
        if case let .entry(entry) = item { return entry.id == model.entry }
        return false
    }

    /// A line opens what it names, or is selected while lines are.
    @ViewBuilder private func line(_ item: Item) -> some View {
        let row = Row(
            item: item, current: isOpen(item),
            // Where a search has found it elsewhere.
            place: item.parent == folder
                ? nil : model.folders.path(to: item.parent).map(\.name).joined(separator: " / "))
        if editing.isEditing {
            row
        } else {
            Button {
                switch item {
                case let .folder(folder, _): model.path.append(.folder(folder.id))
                case let .entry(entry): model.open(entry.id)
                }
            } label: {
                row
            }
        }
    }

    // Text on the clipboard becomes a new text with one press.
    private var pasteRow: some View {
        PasteButton(payloadType: String.self) { strings in
            if let text = strings.first, !text.trimmed().isEmpty { model.take(text) }
        }
        .labelStyle(.titleAndIcon)
        // The system writes on it in white.
        .tint(.on)
        .listRowSeparator(.hidden)
        .frame(maxWidth: .infinity)
        .padding(.vertical, 8)
    }

    // The whole of an empty library or folder takes a file, picked or dropped.
    private var empty: some View {
        VStack(spacing: 16) {
            if let problem = model.problem {
                Text(problem).font(.subheadline).foregroundStyle(.red)
            }
            Button {
                picking = true
            } label: {
                VStack(spacing: 10) {
                    Image(systemName: "arrow.up.doc").font(.largeTitle).foregroundStyle(Color.quiet)
                    Text("Paste text or a link, or open files")
                    Text("Books, documents, web pages, PDFs, pictures of a page")
                        .font(.footnote).foregroundStyle(Color.quiet).multilineTextAlignment(.center)
                }
                .frame(maxWidth: .infinity, minHeight: 220)
                .overlay {
                    RoundedRectangle(cornerRadius: 16)
                        .strokeBorder(Color.track, style: StrokeStyle(lineWidth: 1.5, dash: [6, 5]))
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
            // The file is the sender's only until this returns. In a folder of
            // its own, since two dropped together may have one name.
            let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let copy = folder.appending(path: received.file.lastPathComponent)
            try FileManager.default.copyItem(at: received.file, to: copy)
            return .file(copy)
        }
        ProxyRepresentation { Dropped.text($0) }
    }
}

private struct Row: View {
    let item: Item
    let current: Bool
    /// The folder it is in, named where a search has found it elsewhere.
    let place: String?

    var body: some View {
        HStack(spacing: 12) {
            switch item {
            case .folder:
                Image(systemName: "folder.fill").foregroundStyle(.tint).frame(width: 18)
                    .accessibilityHidden(true)
            case let .entry(entry): Ring(read: entry.progress)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(item.name).font(.body.weight(.medium)).lineLimit(1)
                switch item {
                case let .folder(_, count):
                    Text(count == 0 ? "Empty" : "\(count) \(count == 1 ? "item" : "items")")
                        .font(.footnote).foregroundStyle(Color.quiet)
                case let .entry(entry): details(of: entry)
                }
                if let place, !place.isEmpty {
                    Label(place, systemImage: "folder")
                        .labelStyle(Beside()).font(.footnote).foregroundStyle(Color.quiet).lineLimit(1)
                }
                if case let .entry(entry) = item {
                    Text(when(entry.updated)).font(.footnote).foregroundStyle(Color.quiet).monospacedDigit()
                }
            }
            if case .folder = item {
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Color.faint)
                    .accessibilityHidden(true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(current ? .isSelected : [])
    }

    @ViewBuilder private func details(of entry: Entry) -> some View {
        if entry.kind == .pdf {
            let pages = entry.pages ?? 0
            Label("PDF, \(pages) \(pages == 1 ? "page" : "pages")", systemImage: "doc.richtext")
                .labelStyle(Beside()).font(.footnote).foregroundStyle(Color.quiet)
        } else if entry.kind == .book {
            let parts = entry.pages ?? 0
            Label(
                "\(entry.preview.isEmpty ? "" : "\(entry.preview), ")\(parts) \(parts == 1 ? "part" : "parts")",
                systemImage: "book"
            )
            .labelStyle(Beside()).font(.footnote).foregroundStyle(Color.quiet).lineLimit(1)
        } else if entry.kind == .site {
            Label(entry.preview, systemImage: "globe")
                .labelStyle(Beside()).font(.footnote).foregroundStyle(Color.quiet).lineLimit(1)
        } else if !entry.preview.isEmpty {
            Text(entry.preview).font(.footnote).foregroundStyle(Color.quiet).lineLimit(1)
        }
    }

    private func when(_ date: Date) -> String {
        let calendar = Calendar.current
        if calendar.isDateInToday(date) { return date.formatted(date: .omitted, time: .shortened) }
        return calendar.isDate(date, equalTo: .now, toGranularity: .year)
            ? date.formatted(.dateTime.day().month(.abbreviated))
            : date.formatted(.dateTime.day().month(.abbreviated).year())
    }
}

/// A sign right beside its words, where a list would hold them apart.
private struct Beside: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 4) {
            configuration.icon
            configuration.title
        }
    }
}

/// The library's folders, each a tap away from holding what is moved.
private struct MoveSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let items: [Item]
    /// The folder they are moved from, which a new one is made in.
    let from: Int?
    let done: () -> Void
    @State private var naming = false
    @State private var name = ""

    var body: some View {
        NavigationStack {
            List {
                place(nil, "Library", "books.vertical", depth: 0)
                ForEach(model.folders.tree(), id: \.folder.id) { folder, depth in
                    place(folder.id, folder.name, "folder", depth: depth + 1)
                }
            }
            .navigationTitle(items.count == 1 ? "Move" : "Move \(items.count) items")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .primaryAction) {
                    Button("New folder", systemImage: "folder.badge.plus") {
                        name = ""
                        naming = true
                    }
                }
            }
            .alert("New folder", isPresented: $naming) {
                TextField("Name", text: $name)
                Button("Create and move") {
                    guard !name.trimmed().isEmpty else { return }
                    model.move(items.items, toNew: name, in: from)
                    finish()
                }
                Button("Cancel", role: .cancel) {}
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func place(_ id: Int?, _ name: String, _ image: String, depth: Int) -> some View {
        // Where everything is already, and what a folder holds, are no way
        // to go.
        let closed =
            items.allSatisfy { $0.parent == id }
            || items.items.folders.contains { !model.folders.canMove($0, to: id) }
        return Button {
            model.move(items.items, to: id)
            finish()
        } label: {
            Label {
                Text(name).foregroundStyle(closed ? Color.faint : .primary)
            } icon: {
                Image(systemName: image).foregroundStyle(closed ? AnyShapeStyle(Color.faint) : AnyShapeStyle(.tint))
            }
            .lineLimit(1)
        }
        .padding(.leading, Double(min(depth, 8)) * 20)
        .disabled(closed)
    }

    private func finish() {
        dismiss()
        done()
    }
}

/// How much of a text was read, as a ring that fills.
private struct Ring: View {
    let read: Double

    var body: some View {
        ZStack {
            Circle().stroke(Color.track, lineWidth: 2.5)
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
