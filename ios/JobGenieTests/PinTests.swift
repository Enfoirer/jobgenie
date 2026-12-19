import XCTest
@testable import JobGenie

@MainActor
final class PinTests: XCTestCase {
    private func model(demo: Bool = false) -> AppModel {
        let c = URLSessionConfiguration.ephemeral; c.protocolClasses = [StubProtocol.self]
        let m = AppModel(api: APIClient(baseURL: URL(string: "https://example.test")!, vault: MemoryVault(), configuration: c))
        if demo { m.useDemo() } else { m.user = SessionUser(id: "owner", name: nil, email: "owner@example.test") }
        return m
    }
    private let raw = #"{"_id":"a","company":"Acme","position":"Engineer","status":"applied","dateApplied":"2026-10-01T00:00:00Z","createdAt":"2026-10-01T00:00:00Z"}"#
    func testLegacyDecodeAndStableCreatedOrder() throws {
        let a = try JSONDecoder.jobGenie.decode(Job.self, from: Data(raw.utf8))
        XCTAssertFalse(a.isPinned)
        var b = a; b.id = "b"; b.createdAt = a.createdAt!.addingTimeInterval(60)
        var c = a; c.id = "c"; c.pinned = true
        XCTAssertEqual([b,a,c].pinnedFirst.map(\.id), ["c","b","a"])
        c.pinned = false
        XCTAssertEqual([c,b,a].pinnedFirst.map(\.id), ["b","c","a"])
    }
    func testDemoPinEditUnpinAndResetPreserveHistory() async throws {
        let m = model(demo: true), history = m.histories, events = m.events.map(\.id)
        try await m.setPinned(true, jobID: "demo-2")
        XCTAssertEqual(m.jobs.pinnedFirst.first?.id, "demo-2")
        let job = try XCTUnwrap(m.jobs.first { $0.id == "demo-2" })
        var draft = JobDraft(job: job); draft.notes = "Changed"
        try await m.save(draft, id: job.id)
        XCTAssertTrue(m.jobs.first { $0.id == job.id }!.isPinned)
        XCTAssertEqual(m.histories, history); XCTAssertEqual(m.events.map(\.id), events)
        try await m.setPinned(false, jobID: job.id)
        XCTAssertEqual(m.jobs.pinnedFirst.first?.id, "demo-1")
        await m.signOut(); XCTAssertTrue(m.jobs.isEmpty); XCTAssertFalse(m.pinBusy)
    }
    func testNativeSendsOnlyExplicitBooleanAndUsesConfirmedResponse() async throws {
        let m = model(), raw = raw
        m.jobs = [try JSONDecoder.jobGenie.decode(Job.self, from: Data(raw.utf8))]
        StubProtocol.handler = { request in
            XCTAssertEqual(request.url?.path, "/api/jobs/a"); XCTAssertEqual(request.httpMethod, "PATCH")
            var data = request.httpBody ?? Data()
            if let stream = request.httpBodyStream {
                stream.open(); defer { stream.close() }
                var buffer = [UInt8](repeating: 0, count: 1024)
                while stream.hasBytesAvailable { let n = stream.read(&buffer, maxLength: buffer.count); if n <= 0 { break }; data.append(buffer, count: n) }
            }
            let body = try! JSONSerialization.jsonObject(with: data) as! [String: Bool]
            XCTAssertEqual(body, ["pinned": true])
            return (200, ["Content-Type":"application/json"], Data("{\"job\":\(raw.dropLast()),\"pinned\":true}}".utf8))
        }
        try await m.setPinned(true, jobID: "a")
        XCTAssertTrue(m.jobs[0].isPinned); XCTAssertFalse(m.pinBusy)
        for code in [500,404] {
            StubProtocol.handler = { _ in (code,["Content-Type":"application/json"],Data("{}".utf8)) }
            do { try await m.setPinned(false, jobID: "a"); XCTFail() } catch { }
            XCTAssertTrue(m.jobs[0].isPinned); XCTAssertFalse(m.pinBusy)
        }
    }
    func testResponseMismatchAndUnauthorizedCannotChangePins() async throws {
        let m = model(), raw = raw
        m.jobs = [try JSONDecoder.jobGenie.decode(Job.self, from: Data(raw.utf8))]
        StubProtocol.handler = { _ in (200,["Content-Type":"application/json"],Data("{\"job\":\(raw)}".utf8)) }
        do { try await m.setPinned(true, jobID: "a"); XCTFail() } catch { XCTAssertEqual(error as? APIError,.invalidResponse) }
        XCTAssertFalse(m.jobs[0].isPinned)
        StubProtocol.handler = { _ in (401,["Content-Type":"application/json"],Data("{}".utf8)) }
        do { try await m.setPinned(true, jobID: "a"); XCTFail() } catch { }
        XCTAssertNil(m.user); XCTAssertTrue(m.jobs.isEmpty); XCTAssertFalse(m.pinBusy)
    }
    func testPinLabelsAreLocalized() {
        for key in ["已置顶","取消置顶","置顶申请"] { XCTAssertNotEqual(L10n.string(key, locale: Locale(identifier: "en")),key) }
    }
    func testLatePinReplyCannotRestorePreviousAccount() async throws {
        let c = URLSessionConfiguration.ephemeral; c.protocolClasses = [DelayedHistoryProtocol.self]
        let m = AppModel(api: APIClient(baseURL: URL(string:"https://example.test")!,vault:MemoryVault(),configuration:c))
        m.user = SessionUser(id:"owner",name:nil,email:"owner@example.test")
        m.jobs = [try JSONDecoder.jobGenie.decode(Job.self,from:Data(raw.utf8))]
        let started = expectation(description:"Pin started"), raw = raw
        DelayedHistoryProtocol.handler = { request in
            if request.url!.path == "/api/jobs/a" {
                started.fulfill(); return (Data("{\"job\":\(raw.dropLast()),\"pinned\":true}}".utf8),0.3)
            }
            return (Data("{\"csrfToken\":\"synthetic\",\"url\":\"https://example.test\"}".utf8),0)
        }
        let task = Task { try await m.setPinned(true,jobID:"a") }
        await fulfillment(of:[started],timeout:2)
        await m.signOut(); m.useDemo()
        do { try await task.value; XCTFail("Late request must be discarded") } catch { }
        XCTAssertTrue(m.isDemo); XCTAssertFalse(m.jobs.contains{$0.id == "a"}); XCTAssertFalse(m.pinBusy)
    }
}
