import Foundation

enum DataExportKind: String, CaseIterable, Identifiable {
    case applications, history, tasks
    var id: String { rawValue }
    var title: String { switch self { case .applications: "导出申请 CSV"; case .history: "导出状态历史 CSV"; case .tasks: "导出跟进任务 CSV" } }
    var firstColumn: String { switch self { case .applications: "application_id"; case .history: "history_id"; case .tasks: "task_id" } }
    func filename(now: Date = .now) -> String {
        let formatter = DateFormatter(); formatter.locale = Locale(identifier: "en_US_POSIX"); formatter.timeZone = TimeZone(secondsFromGMT: 0)
        formatter.dateFormat = "yyyyMMdd'T'HHmmssSSS'Z'"
        return "jobgenie-\(rawValue)-\(formatter.string(from: now)).csv"
    }
    func validate(_ data: Data) throws {
        guard data.count <= 4 * 1024 * 1024, data.starts(with: [239, 187, 191]),
              let text = String(data: Data(data.dropFirst(3)), encoding: .utf8), text.hasPrefix("\"\(firstColumn)\","),
              let headerEnd = text.range(of: "\r\n"), text[..<headerEnd.lowerBound].hasSuffix("\"export_time_zone\"") else { throw APIError.invalidResponse }
    }
}

extension AppModel {
    func exportCSV(_ kind: DataExportKind, timeZone: String, jobID: String?) async throws -> Data {
        guard user != nil, !isDemo, TimeZone(identifier: timeZone) != nil,
              jobID == nil || AttachmentPolicy.validID(jobID!) else { throw APIError.invalidInput }
        let current = sessionGeneration
        var query = [URLQueryItem(name: "kind", value: kind.rawValue), URLQueryItem(name: "timeZone", value: timeZone)]
        if let jobID { query.append(URLQueryItem(name: "jobId", value: jobID)) }
        do {
            let data = try await api.send("api/exports", query: query, csv: true)
            guard current == sessionGeneration else { throw CancellationError() }
            try kind.validate(data); return data
        } catch {
            guard current == sessionGeneration else { throw CancellationError() }
            if error as? APIError == .unauthorized { await signOut(); authMessage = APIError.unauthorized.userMessage }
            throw error
        }
    }
}
