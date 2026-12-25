import Foundation

/// A folder of the library, in another one or, with no `parent`, at its top.
/// The rules for them are the web app's (`src/lib/folders.ts`).
public struct Folder: Codable, Identifiable, Equatable, Sendable {
    public let id: Int
    public var name: String
    public var parent: Int?
    public var created: Date

    public init(id: Int, name: String, parent: Int?, created: Date) {
        self.id = id
        self.name = name
        self.parent = parent
        self.created = created
    }
}

extension [Folder] {
    private static var nameLength: Int { 80 }

    /// The folders directly in another, or at the top, by name.
    public func directly(in parent: Int?) -> [Folder] {
        filter { $0.parent == parent }.sorted {
            let order = $0.name.localizedStandardCompare($1.name)
            return order == .orderedSame ? $0.id < $1.id : order == .orderedAscending
        }
    }

    /// The way to a folder from the top, itself last.
    public func path(to id: Int?) -> [Folder] {
        var path: [Folder] = []
        var at = first { $0.id == id }
        while let folder = at, !path.contains(folder) {
            path.insert(folder, at: 0)
            at = folder.parent.flatMap { parent in first { $0.id == parent } }
        }
        return path
    }

    /// A folder and every folder in it, however deep; from the top, all.
    public func within(_ id: Int?) -> Set<Int> {
        guard let id else { return Set(map(\.id)) }
        var found: Set<Int> = []
        var next = [id]
        while let folder = next.popLast() {
            if found.insert(folder).inserted {
                next += filter { $0.parent == folder }.map(\.id)
            }
        }
        return found
    }

    /// Every folder, each under the one it is in, with how deep it is.
    public func tree(in parent: Int? = nil, depth: Int = 0) -> [(folder: Folder, depth: Int)] {
        directly(in: parent).flatMap { [($0, depth)] + tree(in: $0.id, depth: depth + 1) }
    }

    /// The name a folder gets where it is put: as given, or with a number
    /// after it where another folder there, but for `own`, has that name.
    public func freeName(_ given: String, in parent: Int?, own: Int? = nil) -> String {
        let name = given.split(whereSeparator: \.isWhitespace).joined(separator: " ")
            .slice(0, Self.nameLength).trimmed()
        let taken = Set(filter { $0.parent == parent && $0.id != own }.map { $0.name.lowercased() })
        var free = name
        var number = 2
        while taken.contains(free.lowercased()) {
            free = "\(name) \(number)"
            number += 1
        }
        return free
    }

    /// Whether a folder can be put there: not in itself, nor in one it holds.
    public func canMove(_ id: Int, to parent: Int?) -> Bool {
        parent.map { !within(id).contains($0) } ?? true
    }
}
