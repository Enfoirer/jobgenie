import XCTest
@testable import JobGenie

@MainActor
final class AccountDeletionTests: XCTestCase {
    private func model(vault: MemoryVault = MemoryVault(), delayed: Bool = false) -> AppModel {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = delayed ? [DelayedHistoryProtocol.self] : [StubProtocol.self]
        let model = AppModel(api: APIClient(baseURL: URL(string: "https://example.test")!, vault: vault, configuration: config))
        model.user = SessionUser(id: "owner", name: "Fixture", email: "owner@example.test")
        return model
    }
    func testValidationRequiresExactPhraseAndBcryptByteLimit() {
        XCTAssertTrue(AccountDeletionBody(password: "fixture", confirmation: "DELETE").isValid)
        for value in ["delete", " DELETE", "DELETE ", ""] { XCTAssertFalse(AccountDeletionBody(password: "fixture", confirmation: value).isValid) }
        XCTAssertFalse(AccountDeletionBody(password: "", confirmation: "DELETE").isValid)
        XCTAssertFalse(AccountDeletionBody(password: String(repeating: "😀", count: 19), confirmation: "DELETE").isValid)
    }
    func testDeletionSendsOnlyConfirmationAndPasswordAndClearsSessionDataAndPreviewFiles() async throws {
        let vault = MemoryVault()
        let cookie = try XCTUnwrap(HTTPCookie(properties: [.name: "__Secure-next-auth.session-token", .value: "fixture-session", .domain: "example.test", .path: "/", .secure: "TRUE", .expires: Date.now.addingTimeInterval(3600)]))
        vault.data = try JSONEncoder().encode([try XCTUnwrap(SavedCookie(cookie))])
        let model = model(vault: vault); let previous = model.sessionGeneration
        StubProtocol.handler = { _ in (200, ["Content-Type": "application/json"], Data(#"{"user":{"id":"owner","email":"owner@example.test"},"expires":"2099-01-01T00:00:00Z"}"#.utf8)) }
        _ = try await model.api.restore()
        model.jobs = DemoData.jobs; model.events = DemoData.events; model.mailboxes = DemoData.mailboxes
        let file = try model.attachmentCache.store(Data("%PDF-fixture".utf8), name: "fixture.pdf")
        StubProtocol.handler = { request in
            XCTAssertEqual(request.url?.path, "/api/account"); XCTAssertEqual(request.httpMethod, "DELETE")
            let data: Data
            if let bytes = request.httpBody { data = bytes } else {
                let stream = request.httpBodyStream!; stream.open(); defer { stream.close() }
                var buffer = [UInt8](repeating: 0, count: 512), result = Data()
                while stream.hasBytesAvailable { let count = stream.read(&buffer, maxLength: buffer.count); if count <= 0 { break }; result.append(buffer, count: count) }; data = result
            }
            let body = try JSONSerialization.jsonObject(with: data) as! [String: String]
            XCTAssertEqual(body, ["password": "fixture-password", "confirmation": "DELETE"])
            return (200, ["Content-Type": "application/json", "Set-Cookie": "__Secure-next-auth.session-token=; Path=/; Secure; Max-Age=0"], Data(#"{"deleted":true}"#.utf8))
        }
        try await model.deleteAccount(password: "fixture-password", confirmation: "DELETE")
        XCTAssertNil(model.user); XCTAssertNil(vault.data); XCTAssertTrue(model.jobs.isEmpty); XCTAssertTrue(model.events.isEmpty)
        XCTAssertTrue(model.mailboxes.isEmpty); XCTAssertTrue(model.pendingMail.isEmpty); XCTAssertTrue(model.followUpTasks.isEmpty)
        XCTAssertNotEqual(model.sessionGeneration, previous); XCTAssertFalse(model.accountDeletionBusy)
        XCTAssertFalse(FileManager.default.fileExists(atPath: file.path))
        XCTAssertEqual(model.authMessage?.localized(locale: Locale(identifier: "en")), "Your account and associated data have been permanently deleted.")
    }
    func testWrongPasswordAndUnavailableServiceKeepAccountAndNeverRetryAutomatically() async {
        for (status, expected) in [(403, APIError.currentPassword), (503, APIError.server)] {
            let model = model(); var calls = 0
            StubProtocol.handler = { _ in calls += 1; return (status, ["Content-Type": "application/json"], Data("{}".utf8)) }
            do { try await model.deleteAccount(password: "wrong", confirmation: "DELETE"); XCTFail() }
            catch { XCTAssertEqual(error as? APIError, expected) }
            XCTAssertEqual(calls, 1); XCTAssertEqual(model.user?.id, "owner"); XCTAssertFalse(model.accountDeletionBusy)
        }
    }
    func testInvalidAndDemoRequestsNeverReachAccountAPI() async {
        let model = model(); StubProtocol.handler = { _ in XCTFail("Invalid deletion must stay local"); return (500, [:], Data()) }
        do { try await model.deleteAccount(password: "fixture", confirmation: "delete"); XCTFail() } catch { }
        model.useDemo()
        do { try await model.deleteAccount(password: "fixture", confirmation: "DELETE"); XCTFail() } catch { }
        XCTAssertEqual(model.user?.id, "demo")
    }
    func testLateReadCannotRestoreDataAfterDeletion() async throws {
        let model = model(delayed: true)
        DelayedHistoryProtocol.handler = { request in
            if request.url?.path == "/api/account" { return (Data(#"{"deleted":true}"#.utf8), 0.01) }
            return (Data(#"{"jobs":[{"_id":"late","company":"Late","position":"Engineer","status":"applied","dateApplied":"2026-12-07T00:00:00Z"}]}"#.utf8), 0.25)
        }
        let reading = Task { await model.refreshJobs() }; try await Task.sleep(for: .milliseconds(30))
        try await model.deleteAccount(password: "fixture", confirmation: "DELETE"); await reading.value
        XCTAssertNil(model.user); XCTAssertTrue(model.jobs.isEmpty)
    }
    func testLateDeletionResponseDoesNotSignOutReplacementAccount() async throws {
        let model = model(delayed: true)
        DelayedHistoryProtocol.handler = { _ in (Data(#"{"deleted":true}"#.utf8), 0.2) }
        let deleting = Task { try await model.deleteAccount(password: "fixture", confirmation: "DELETE") }
        try await Task.sleep(for: .milliseconds(30)); model.useDemo()
        do { try await deleting.value; XCTFail() } catch { }
        XCTAssertEqual(model.user?.id, "demo"); XCTAssertFalse(model.accountDeletionBusy)
    }
    func testForgettingPreferencesRemovesOnlyTheSpecifiedAccount() throws {
        let suite = "DeletionTests-" + UUID().uuidString, defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let api = model().api
        for prefix in ["jobgenie.feedback.", "jobgenie.onboarding.ios."] {
            defaults.set(Data("fixture".utf8), forKey: prefix + api.baseURL.absoluteString + ".owner")
            defaults.set(Data("foreign".utf8), forKey: prefix + api.baseURL.absoluteString + ".foreign")
        }
        FeedbackCoordinator(api: api, defaults: defaults).forgetAccount("owner")
        OnboardingCoordinator(api: api, defaults: defaults).forgetAccount("owner")
        for prefix in ["jobgenie.feedback.", "jobgenie.onboarding.ios."] {
            XCTAssertNil(defaults.data(forKey: prefix + api.baseURL.absoluteString + ".owner"))
            XCTAssertNotNil(defaults.data(forKey: prefix + api.baseURL.absoluteString + ".foreign"))
        }
    }
}
