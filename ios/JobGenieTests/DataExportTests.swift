import XCTest
@testable import JobGenie

@MainActor
final class DataExportTests: XCTestCase {
    private func model(delayed: Bool = false) -> AppModel {
        let configuration = URLSessionConfiguration.ephemeral; configuration.protocolClasses = delayed ? [DelayedHistoryProtocol.self] : [StubProtocol.self]
        let model = AppModel(api: APIClient(baseURL: URL(string: "https://example.test")!, vault: MemoryVault(), configuration: configuration))
        model.user = SessionUser(id: "owner", name: nil, email: "fixture@example.test"); return model
    }
    nonisolated static func csv(_ kind: String = "applications") -> Data {
        let first = kind == "applications" ? "application_id" : kind == "history" ? "history_id" : "task_id"
        return Data("\u{FEFF}\"\(first)\",\"company\",\"export_time_zone\"\r\n\"\t012345678901234567890123\",\"中文公司 🧑🏽‍💻\",\"Asia/Shanghai\"\r\n".utf8)
    }
    func testAllKindsPreserveRawUTF8AndEncodeOnlyAllowedQueryOptions() async throws {
        let model = model()
        for kind in DataExportKind.allCases {
            StubProtocol.handler = { request in
                XCTAssertEqual(request.url?.path, "/api/exports"); XCTAssertEqual(request.value(forHTTPHeaderField: "Accept"), "text/csv")
                let query = URLComponents(url: request.url!, resolvingAgainstBaseURL: false)!.queryItems!
                XCTAssertEqual(Set(query.map(\.name)), ["kind", "timeZone", "jobId"])
                XCTAssertEqual(query.first { $0.name == "kind" }?.value, kind.rawValue)
                XCTAssertEqual(query.first { $0.name == "timeZone" }?.value, "Asia/Shanghai")
                return (200, ["Content-Type": "text/csv; charset=utf-8"], Self.csv(kind.rawValue))
            }
            let data = try await model.exportCSV(kind, timeZone: "Asia/Shanghai", jobID: "012345678901234567890123")
            XCTAssertEqual(data, Self.csv(kind.rawValue))
        }
    }
    func testCSVValidationRejectsJSONHTMLWrongDatasetInvalidUTF8AndMissingBOM() throws {
        for bytes in [Data("{}".utf8), Data("<html>login</html>".utf8), Self.csv("history"), Data(Self.csv().dropFirst(3)), Data([239,187,191,255])] {
            XCTAssertThrowsError(try DataExportKind.applications.validate(bytes))
        }
        try DataExportKind.applications.validate(Self.csv())
        XCTAssertThrowsError(try DataExportKind.applications.validate(Data(repeating: 65, count: 4 * 1024 * 1024 + 1)))
    }
    func testWrongResponseTypeDoesNotBecomeAnExportFile() async {
        let model = model(); StubProtocol.handler = { _ in (200, ["Content-Type": "application/json"], Data("{}".utf8)) }
        do { _ = try await model.exportCSV(.applications, timeZone: "UTC", jobID: nil); XCTFail() }
        catch { XCTAssertEqual(error as? APIError, .invalidResponse) }
    }
    func testUnauthorizedExportClearsSessionAndOversizeKeepsAccountAvailable() async {
        let model = model(); StubProtocol.handler = { _ in (413, ["Content-Type": "application/json"], Data("{}".utf8)) }
        do { _ = try await model.exportCSV(.tasks, timeZone: "UTC", jobID: nil); XCTFail() }
        catch { XCTAssertEqual(error as? APIError, .fileTooLarge) }; XCTAssertNotNil(model.user)
        StubProtocol.handler = { _ in (401, ["Content-Type": "application/json"], Data("{}".utf8)) }
        do { _ = try await model.exportCSV(.history, timeZone: "UTC", jobID: nil); XCTFail() }
        catch { XCTAssertEqual(error as? APIError, .unauthorized) }; XCTAssertNil(model.user)
    }
    func testDemoAndInvalidScopeNeverCallAccountExport() async {
        let model = model(); model.useDemo(); StubProtocol.handler = { _ in XCTFail("Demo export must not access real data"); return (500, [:], Data()) }
        do { _ = try await model.exportCSV(.applications, timeZone: "UTC", jobID: nil); XCTFail() }
        catch { XCTAssertEqual(error as? APIError, .invalidInput) }
        let real = self.model()
        for (zone, id) in [("invalid-zone", String?.none), ("UTC", "../foreign")] {
            do { _ = try await real.exportCSV(.applications, timeZone: zone, jobID: id); XCTFail() }
            catch { XCTAssertEqual(error as? APIError, .invalidInput) }
        }
    }
    func testLateExportCannotReturnDataAfterAccountSwitch() async throws {
        let model = model(delayed: true)
        DelayedHistoryProtocol.handler = { _ in (Self.csv(), 0.2) }
        let export = Task { try await model.exportCSV(.applications, timeZone: "UTC", jobID: nil) }
        try await Task.sleep(for: .milliseconds(30)); model.useDemo()
        do { _ = try await export.value; XCTFail() } catch { }
        XCTAssertEqual(model.user?.id, "demo")
    }
    func testFilenamesAndLanguageResourcesAreStableAndPrivate() {
        let now = Date(timeIntervalSince1970: 1_796_342_400)
        for kind in DataExportKind.allCases {
            XCTAssertNotNil(kind.filename(now: now).range(of: "^jobgenie-(applications|history|tasks)-[0-9TZ]+\\.csv$", options: .regularExpression))
            XCTAssertNotEqual(L10n.string(kind.title, locale: Locale(identifier: "en")), kind.title)
            XCTAssertEqual(L10n.string(kind.title, locale: Locale(identifier: "zh-Hans")), kind.title)
        }
        XCTAssertEqual(CSVExportDocument(data: Self.csv()).data, Self.csv())
    }
}
