import Foundation

enum ApplicationTags {
    static let limitMessage = "最多添加 10 个标签，每个标签为 1–30 个字符，且不能包含控制字符。"
    private static let spaces = CharacterSet(charactersIn: "\u{0009}\u{000a}\u{000b}\u{000c}\u{000d} \u{00a0}\u{1680}\u{2000}\u{2001}\u{2002}\u{2003}\u{2004}\u{2005}\u{2006}\u{2007}\u{2008}\u{2009}\u{200a}\u{2028}\u{2029}\u{202f}\u{205f}\u{3000}\u{feff}")
    static func key(_ tag: String) -> String { tag.precomposedStringWithCanonicalMapping.lowercased() }
    static func normalize(_ tags: [String]) throws -> [String] {
        guard tags.count <= 10 else { throw APIError.invalidInput }
        var result: [String] = [], seen = Set<String>()
        for raw in tags {
            let tag = raw.precomposedStringWithCanonicalMapping.trimmingCharacters(in: spaces).replacingOccurrences(of: " +", with: " ", options: .regularExpression)
            guard !tag.isEmpty, tag.utf16.count <= 30,
                  !tag.unicodeScalars.contains(where: { $0.value < 32 || (127...159).contains($0.value) || [0x2028,0x2029].contains($0.value) }) else { throw APIError.invalidInput }
            if seen.insert(key(tag)).inserted { result.append(tag) }
        }
        return result
    }
    static func appending(_ input: String, to tags: [String]) throws -> [String] {
        if input.trimmingCharacters(in: spaces).isEmpty { return try normalize(tags) }
        let tag = try normalize([input])[0]
        return try normalize(tags.contains(where: { key($0) == key(tag) }) ? tags : tags + [tag])
    }
    static func choices(_ jobs: [Job], keeping selected: String? = nil) -> [String] {
        var tags: [String] = [], seen = Set<String>()
        for tag in (selected.map { [$0] } ?? []) + jobs.flatMap(\.labels) {
            if seen.insert(key(tag)).inserted { tags.append(tag) }
        }
        return tags.sorted()
    }
    static func matches(_ job: Job, selected: String?) -> Bool {
        guard let selected else { return true }
        return job.labels.contains { key($0) == key(selected) }
    }
}
