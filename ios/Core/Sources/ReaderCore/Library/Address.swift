import Foundation

/// The addresses of websites, as a reader writes them.
public enum Address {
    /// The page an address leads to, with or without what comes before its
    /// name, or nil for anything else.
    public static func url(_ written: String) -> URL? {
        let written = written.trimmed()
        guard !written.isEmpty, !written.contains(where: \.isWhitespace) else { return nil }
        let isWhole = hasScheme(written)
        guard isWhole || !written.contains("://"),
            let url = URL(string: isWhole ? written : "https://\(written)"),
            let host = url.host(), isWhole || host.contains("."), !host.hasPrefix("."), !host.hasSuffix("."),
            // A name and a password in front of the site's name can pass for it.
            url.user() == nil
        else { return nil }
        return url
    }

    /// The page a text leads to that is nothing but its address.
    public static func only(_ text: String) -> URL? {
        let text = text.trimmed()
        return hasScheme(text) || text.lowercased().hasPrefix("www.") ? url(text) : nil
    }

    static func hasScheme(_ written: String) -> Bool {
        let start = written.prefix(8).lowercased()
        return start.hasPrefix("https://") || start.hasPrefix("http://")
    }

    /// The address of a page as a whole, without the place in it that a link
    /// may name. Some sites tell their pages apart there.
    public static func page(_ url: URL) -> URL {
        guard let place = url.fragment(), !place.hasPrefix("/"), !place.hasPrefix("!"),
            var parts = URLComponents(url: url, resolvingAgainstBaseURL: true)
        else { return url }
        parts.fragment = nil
        return parts.url ?? url
    }

    /// The site's name as it is shown.
    public static func site(_ url: URL) -> String {
        let host = url.host(percentEncoded: false) ?? url.absoluteString
        return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
    }
}

/// The words a reading stopped at, by which its place is found again on a
/// page that has changed since.
public enum Quote {
    private static let length = 80

    public static func at(_ place: Int, in text: String) -> String {
        text.slice(place, min(text.units, place + length))
    }

    /// Where the words stand in a text, the nearest to where they stood, or
    /// nil if they are gone from it.
    public static func find(_ quote: String, near place: Int, in text: String) -> Int? {
        guard !quote.isEmpty else { return nil }
        let text = text as NSString
        let units = (quote as NSString).length
        if place >= 0, place + units <= text.length,
            text.substring(with: NSRange(location: place, length: units)) == quote
        {
            return place
        }
        var nearest: Int?
        var from = 0
        while from < text.length {
            let found = text.range(
                of: quote, options: .literal, range: NSRange(location: from, length: text.length - from))
            guard found.location != NSNotFound else { break }
            if nearest.map({ abs(found.location - place) < abs($0 - place) }) ?? true { nearest = found.location }
            // Further on they only stand further away.
            if found.location >= place { break }
            from = found.location + 1
        }
        return nearest
    }
}
