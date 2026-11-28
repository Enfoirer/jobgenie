import XCTest
@testable import JobGenie

@MainActor
final class OnboardingTests: XCTestCase {
    private let suite = "onboarding-tests-\(UUID().uuidString)"
    private var defaults: UserDefaults { UserDefaults(suiteName: suite)! }
    override func tearDown() async throws { defaults.removePersistentDomain(forName: suite); try await super.tearDown() }
    private func coordinator(delayed: Bool = false, base: String = "https://example.test") -> OnboardingCoordinator {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = delayed ? [DelayedHistoryProtocol.self] : [StubProtocol.self]
        return OnboardingCoordinator(api: APIClient(baseURL: URL(string: base)!, vault: MemoryVault(), configuration: configuration), defaults: defaults)
    }
    nonisolated private static func response(_ eligible: Bool, _ outcome: String? = nil) -> Data {
        Data("{\"eligible\":\(eligible),\"outcome\":\(outcome.map { "\"\($0)\"" } ?? "null")}".utf8)
    }
    func testAutomaticGuideRequiresEligibilityAndSafeSurface() async {
        let guide = coordinator(); guide.start(userID: "a", demo: false)
        guide.showAutomatically(safe: true); XCTAssertNil(guide.presentation)
        StubProtocol.handler = { request in
            XCTAssertEqual(request.url?.path, "/api/onboarding/ios")
            return (200,["Content-Type":"application/json"],Self.response(true))
        }
        await guide.refresh(); guide.showAutomatically(safe: false); XCTAssertNil(guide.presentation)
        guide.showAutomatically(safe: true); XCTAssertTrue(guide.presentation?.automatic == true)
    }
    func testTerminalChoiceSurvivesRestartAndManualReplayDoesNotRewriteIt() async {
        for outcome in [OnboardingOutcome.completed, .skipped] {
            let id = outcome.rawValue, guide = coordinator()
            guide.start(userID: id, demo: false)
            StubProtocol.handler = { _ in (200,["Content-Type":"application/json"],Self.response(true)) }
            await guide.refresh(); guide.showAutomatically(safe: true)
            StubProtocol.handler = { request in (200,["Content-Type":"application/json"],Self.response(false,outcome.rawValue)) }
            guide.finish(outcome); await guide.retry()
            let restarted = coordinator(); restarted.start(userID: id, demo: false)
            restarted.showAutomatically(safe: true); XCTAssertNil(restarted.presentation)
            var writes = 0
            StubProtocol.handler = { request in
                if request.httpMethod == "POST" { writes += 1 }
                return (200,["Content-Type":"application/json"],Self.response(false,outcome.rawValue))
            }
            restarted.openManual(); await restarted.refresh(); XCTAssertNotNil(restarted.presentation)
            restarted.finish(outcome == .completed ? .skipped : .completed); await restarted.retry()
            XCTAssertNil(restarted.presentation); XCTAssertEqual(writes,0)
            restarted.reset()
        }
    }
    func testOfflineChoiceRetriesAfterRestartWithoutCrossingAccountOrService() async {
        let guide = coordinator(); guide.start(userID: "a", demo: false)
        StubProtocol.handler = { _ in throw URLError(.notConnectedToInternet) }
        guide.openManual(); guide.finish(.skipped); await guide.retry(); XCTAssertNotNil(guide.notice)
        let restarted = coordinator(); restarted.start(userID: "a", demo: false)
        restarted.showAutomatically(safe: true); XCTAssertNil(restarted.presentation)
        var writes = 0
        StubProtocol.handler = { request in
            if request.httpMethod == "POST" { writes += 1 }
            return (200,["Content-Type":"application/json"],Self.response(false,"skipped"))
        }
        await restarted.refresh(); XCTAssertNil(restarted.notice); XCTAssertEqual(writes,1)
        let other = coordinator(); other.start(userID: "b", demo: false)
        StubProtocol.handler = { _ in (200,["Content-Type":"application/json"],Self.response(true)) }
        await other.refresh(); other.showAutomatically(safe: true); XCTAssertNotNil(other.presentation)
        let service = coordinator(base: "https://other.test"); service.start(userID: "a", demo: false)
        await service.refresh(); service.showAutomatically(safe: true); XCTAssertNotNil(service.presentation)
        guide.reset(); restarted.reset(); other.reset(); service.reset()
    }
    func testLateEligibilityCannotEraseLocalDismissalOrNextAccount() async {
        let guide = coordinator(delayed: true); guide.start(userID: "a", demo: false)
        let started = expectation(description: "Old status started")
        DelayedHistoryProtocol.handler = { _ in started.fulfill(); return (Self.response(true),0.15) }
        let request = Task { await guide.refresh() }
        await fulfillment(of: [started],timeout: 2)
        guide.start(userID: "b", demo: false)
        await request.value; XCTAssertFalse(guide.eligible); XCTAssertNil(guide.presentation)
    }
    func testStatusRefreshKeepsManualGuideOpenAndRejectsInvalidOutput() async {
        let guide = coordinator(); guide.start(userID: "a", demo: false)
        StubProtocol.handler = { _ in (200,["Content-Type":"application/json"],Self.response(false,"completed")) }
        await guide.refresh(); guide.openManual(); await guide.refresh(); XCTAssertNotNil(guide.presentation)
        guide.finish(.skipped); XCTAssertNil(guide.presentation)
        let invalid = coordinator(); invalid.start(userID: "new", demo: false)
        StubProtocol.handler = { _ in (200,["Content-Type":"application/json"],Self.response(true,"completed")) }
        await invalid.refresh(); XCTAssertFalse(invalid.eligible); XCTAssertNil(invalid.presentation)
    }
    func testUnauthorizedClearsGuideAndCallsAccountCleanup() async {
        let guide = coordinator(); guide.start(userID: "a", demo: false)
        var expired = false; guide.onUnauthorized = { expired = true }
        StubProtocol.handler = { _ in (401,["Content-Type":"application/json"],Data("{}".utf8)) }
        guide.openManual(); await guide.refresh()
        for _ in 0..<10 { if expired { break }; await Task.yield() }
        XCTAssertTrue(expired); XCTAssertNil(guide.presentation)
    }
    func testDemoUsesNoNetworkOrPersistentChoicesAndCreationIsConsumedOnce() async {
        StubProtocol.handler = { _ in XCTFail("Demo cannot call onboarding APIs"); throw URLError(.badURL) }
        let guide = coordinator(); guide.start(userID: "demo", demo: true)
        await guide.refresh(); guide.showAutomatically(safe: true); XCTAssertNil(guide.presentation)
        guide.openManual(); XCTAssertNotNil(guide.presentation); guide.finish(.completed, create: true)
        XCTAssertTrue(guide.consumeCreateRequest()); XCTAssertFalse(guide.consumeCreateRequest())
        XCTAssertTrue(defaults.dictionaryRepresentation().keys.filter { $0.hasPrefix("jobgenie.onboarding") }.isEmpty)
    }
    func testEmptyDataRequiresSuccessfulReadsAndResetsOnLogout() async {
        let config = URLSessionConfiguration.ephemeral; config.protocolClasses = [StubProtocol.self]
        let model = AppModel(api: APIClient(baseURL: URL(string:"https://example.test")!,vault:MemoryVault(),configuration:config))
        model.user = SessionUser(id:"a",name:"Tester",email:"a@example.test")
        StubProtocol.handler = { _ in (503,["Content-Type":"application/json"],Data("{}".utf8)) }
        await model.refreshJobs(); await model.refreshSchedule()
        XCTAssertFalse(model.jobsLoaded); XCTAssertFalse(model.scheduleLoaded)
        StubProtocol.handler = { request in (200,["Content-Type":"application/json"],Data((request.url!.path == "/api/jobs" ? "{\"jobs\":[]}" : "{\"events\":[]}").utf8)) }
        await model.refreshJobs(); await model.refreshSchedule()
        XCTAssertTrue(model.jobsLoaded); XCTAssertTrue(model.scheduleLoaded)
        await model.signOut(); XCTAssertFalse(model.jobsLoaded); XCTAssertFalse(model.scheduleLoaded)
    }
    func testEnglishAndChineseGuideResources() {
        for key in ["使用引导","管理你的求职申请","掌握面试与笔试时间","保存投递时使用的材料","创建第一份申请","上传第一份简历","前往申请",
                    "添加公司和职位后，即可记录状态、安排面试并关联投递材料。","调整搜索或状态筛选以查看已有申请。",
                    "切换申请视图，查看并恢复需要继续跟进的申请。","查看活跃申请"] {
            XCTAssertNotEqual(L10n.string(key,locale:Locale(identifier:"en")),key)
            XCTAssertEqual(L10n.string(key,locale:Locale(identifier:"zh-Hans")),key)
        }
        XCTAssertEqual(String(format:L10n.string("第 %lld 步，共 3 步",locale:Locale(identifier:"en")),Int64(1)),"Step 1 of 3")
    }
    func testRealIOSOnboardingAPI() async throws {
        guard let base = ProcessInfo.processInfo.environment["JOBGENIE_TEST_BASE_URL"] else { throw XCTSkip("Run isolated onboarding acceptance") }
        let api = APIClient(baseURL:URL(string:base)!,vault:MemoryVault())
        _ = try await api.signIn(email:"ios-acceptance@example.test",password:"ios-local-test-password",remember:false)
        let initial = try await api.iosOnboardingStatus(); XCTAssertTrue(initial.eligible); XCTAssertNil(initial.outcome)
        let skipped = try await api.saveIOSOnboarding(.skipped); XCTAssertEqual(skipped.outcome,.skipped)
        let repeated = try await api.saveIOSOnboarding(.completed); XCTAssertEqual(repeated.outcome,.skipped)
        try await api.signOut()
    }
}
