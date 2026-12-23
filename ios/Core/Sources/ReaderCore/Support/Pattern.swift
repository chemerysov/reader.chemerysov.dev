import Foundation

/// A regular expression that behaves as the web app's JavaScript ones do, so
/// that both cut and rewrite a text alike: places are UTF-16 offsets, as a
/// JavaScript string's are, and the classes mean what they mean there.
///
/// Written in ICU's syntax, with these stand-ins put in by `init`:
/// `\d`, `\w`, `\s` and `\b` are JavaScript's, which know ASCII digits and
/// word characters only, and `$` is the very end of the text, where ICU's
/// also matches before a last line break.
public struct Pattern: Sendable {
    public let regex: NSRegularExpression

    /// JavaScript's white space and line ends.
    static let space = #"\t\n\u000B\f\r \u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF"#
    private static let word = "A-Za-z0-9_"

    public init(_ pattern: String, _ options: NSRegularExpression.Options = []) {
        var source = ""
        var inClass = 0
        var escaped = false
        for character in pattern {
            if escaped {
                escaped = false
                switch character {
                case "d": source += inClass > 0 ? "0-9" : "[0-9]"
                case "w": source += inClass > 0 ? Self.word : "[\(Self.word)]"
                case "s": source += inClass > 0 ? Self.space : "[\(Self.space)]"
                case "S": source += "[^\(Self.space)]"
                case "b":
                    source +=
                        "(?:(?<=[\(Self.word)])(?![\(Self.word)])|(?<![\(Self.word)])(?=[\(Self.word)]))"
                default: source += "\\\(character)"
                }
                continue
            }
            switch character {
            case "\\": escaped = true
            case "[":
                inClass += 1
                source.append(character)
            case "]":
                inClass = max(0, inClass - 1)
                source.append(character)
            case "$" where inClass == 0 && !options.contains(.anchorsMatchLines):
                source += "\\z"
            default: source.append(character)
            }
        }
        // A pattern is part of the app: one that does not compile is a mistake
        // in it, found by the first test.
        regex = try! NSRegularExpression(pattern: source, options: options)
    }

    public func test(_ text: String) -> Bool {
        regex.firstMatch(in: text, range: NSRange(location: 0, length: text.utf16.count)) != nil
    }

    public func first(in text: String, from: Int = 0) -> NSTextCheckingResult? {
        let length = text.utf16.count
        guard from <= length else { return nil }
        return regex.firstMatch(in: text, range: NSRange(location: from, length: length - from))
    }

    public func matches(in text: String) -> [NSTextCheckingResult] {
        regex.matches(in: text, range: NSRange(location: 0, length: text.utf16.count))
    }

    public func count(in text: String) -> Int {
        regex.numberOfMatches(in: text, range: NSRange(location: 0, length: text.utf16.count))
    }

    /// Every match replaced by a template, in which `$1` is the first group.
    public func replace(_ text: String, with template: String) -> String {
        regex.stringByReplacingMatches(
            in: text, range: NSRange(location: 0, length: text.utf16.count), withTemplate: template)
    }

    /// Every match replaced by what `make` gives for it: the match itself,
    /// its groups, and where it starts.
    public func replace(_ text: String, _ make: (_ groups: [String], _ at: Int) -> String) -> String {
        let source = text as NSString
        var result = ""
        var from = 0
        for match in matches(in: text) {
            result += source.substring(with: NSRange(location: from, length: match.range.location - from))
            let groups = (0..<match.numberOfRanges).map { index -> String in
                let range = match.range(at: index)
                return range.location == NSNotFound ? "" : source.substring(with: range)
            }
            result += make(groups, match.range.location)
            from = match.range.location + match.range.length
        }
        result += source.substring(from: from)
        return result
    }
}

extension String {
    /// The text from one UTF-16 offset to another, as JavaScript's `slice`.
    public func slice(_ from: Int, _ to: Int? = nil) -> String {
        let source = self as NSString
        let end = min(to ?? source.length, source.length)
        let start = min(max(0, from), end)
        return source.substring(with: NSRange(location: start, length: end - start))
    }

    /// Its length as JavaScript counts it.
    public var units: Int { utf16.count }

    private static let spaces = Pattern("^\\s+")
    private static let spacesAtEnd = Pattern("\\s+$")

    /// Without the white space JavaScript's `trimStart` takes off.
    public func trimmedStart() -> String {
        guard let match = Self.spaces.first(in: self) else { return self }
        return slice(match.range.length)
    }

    public func trimmedEnd() -> String {
        guard let match = Self.spacesAtEnd.first(in: self) else { return self }
        return slice(0, match.range.location)
    }

    public func trimmed() -> String { trimmedStart().trimmedEnd() }

    /// The UTF-16 offset of `other` at or after `from`, or nil.
    public func offset(of other: String, from: Int = 0) -> Int? {
        let source = self as NSString
        guard from <= source.length else { return nil }
        let found = source.range(
            of: other, options: [.literal], range: NSRange(location: from, length: source.length - from))
        return found.location == NSNotFound ? nil : found.location
    }
}
