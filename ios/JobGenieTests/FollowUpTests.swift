import XCTest
@testable import JobGenie

@MainActor
final class FollowUpTests: XCTestCase {
    nonisolated static let fixture = #"{"_id":"012345678901234567890124","jobId":"012345678901234567890123","title":"Contact HR","notes":"Next steps","dueAt":"2030-12-01T10:30:00Z","reminderEnabled":true,"completedAt":null,"version":0,"company":"Acme","position":"Engineer","archived":false}"#
    private func task() throws -> FollowUpTask { try JSONDecoder.jobGenie.decode(FollowUpTask.self,from:Data(Self.fixture.utf8)) }
    private func model() -> AppModel {
        let config = URLSessionConfiguration.ephemeral; config.protocolClasses = [StubProtocol.self]
        let model = AppModel(api: APIClient(baseURL:URL(string:"https://example.test")!,vault:MemoryVault(),configuration:config))
        model.user = SessionUser(id:"u",name:nil,email:"fixture@example.test"); return model
    }
    func testDraftBoundsAndExplicitNullDeadline() throws {
        var draft = FollowUpDraft(jobID:"012345678901234567890123");draft.title="Contact HR"
        let json = try JSONSerialization.jsonObject(with:draft.body(existing:nil,requestID:UUID().uuidString)) as! [String:Any]
        XCTAssertTrue(json["dueAt"] is NSNull);XCTAssertNotNil(json["requestId"]);XCTAssertNil(json["version"])
        let patch = try JSONSerialization.jsonObject(with:draft.body(existing:try task(),requestID:UUID().uuidString)) as! [String:Any]
        XCTAssertEqual(patch["version"] as? Int,0);XCTAssertNil(patch["jobId"]);XCTAssertNil(patch["requestId"])
        draft.title=" ";XCTAssertFalse(draft.isValid);draft.title=String(repeating:"x",count:201);XCTAssertFalse(draft.isValid)
        draft.title="Valid";draft.notes=String(repeating:"x",count:4001);XCTAssertFalse(draft.isValid)
        draft.notes="";draft.dueAt=Date(timeIntervalSince1970:0);XCTAssertFalse(draft.isValid)
        draft.dueAt = Date(timeIntervalSince1970: 1_922_350_245.123)
        let timed = try JSONSerialization.jsonObject(with: draft.body(existing: try task(), requestID: UUID().uuidString)) as! [String:Any]
        XCTAssertTrue((timed["dueAt"] as? String)?.contains(".123Z") == true)
    }
    func testCompletionAndDeadlineFiltersAreIndependent() throws {
        var item=try task();let now=Date(timeIntervalSince1970:2_000_000_000)
        XCTAssertTrue(TaskFilter.open.includes(item,now:now));XCTAssertTrue(TaskFilter.overdue.includes(item,now:now))
        item.dueAt=nil;XCTAssertTrue(TaskFilter.unscheduled.includes(item,now:now));XCTAssertFalse(TaskFilter.overdue.includes(item,now:now))
        item.completedAt=now;XCTAssertTrue(TaskFilter.completed.includes(item,now:now));XCTAssertFalse(TaskFilter.open.includes(item,now:now))
    }
    func testTaskReminderContractUsesTaskIdentityWithoutHistory() throws {
        let item=try JSONDecoder.jobGenie.decode(ReminderItem.self,from:Data(#"{"id":"t:task:2","taskId":"t","jobId":"j","kind":"task","revision":2,"company":"Acme","position":"Engineer","label":"Contact HR","time":"2030-12-01T10:30:00Z","dueAt":"2030-12-01T09:30:00Z","status":"unread","canSnooze":true}"#.utf8))
        XCTAssertNil(item.historyId);XCTAssertEqual(item.taskId,"t");XCTAssertEqual(item.title,"跟进任务")
        let json=try JSONSerialization.jsonObject(with:JSONEncoder().encode(ReminderActionBody(historyId:item.historyId,taskId:item.taskId,kind:item.kind,revision:item.revision,action:.read))) as! [String:Any]
        XCTAssertNil(json["historyId"]);XCTAssertEqual(json["taskId"] as? String,"t")
    }
    func testDemoTaskLifecycleNeverChangesApplicationStatusAndLogoutClearsTasks() async throws {
        let model=model();model.useDemo();let job=try XCTUnwrap(model.jobs.first)
        let original=model.jobs;var draft=FollowUpDraft(jobID:job.id);draft.title="Prepare interview";draft.dueAt = .now.addingTimeInterval(1800)
        try await model.saveTask(draft,existing:nil,requestID:UUID().uuidString)
        let item=try XCTUnwrap(model.followUpTasks.first);XCTAssertTrue(model.events.contains{$0.taskId==item.id})
        XCTAssertTrue(model.reminders.contains{$0.taskId==item.id})
        try await model.changeTask(item);XCTAssertNotNil(model.followUpTasks.first?.completedAt);XCTAssertFalse(model.events.contains{$0.taskId==item.id})
        try await model.changeTask(try XCTUnwrap(model.followUpTasks.first));XCTAssertNil(model.followUpTasks.first?.completedAt)
        XCTAssertEqual(model.jobs,original);await model.signOut();XCTAssertTrue(model.followUpTasks.isEmpty)
    }
    func testFailedReadIsNotSuccessfulEmptyAndUnauthorizedClearsPrivateTasks() async throws {
        let model=model();model.followUpTasks=[try task()]
        StubProtocol.handler={_ in (503,["Content-Type":"application/json"],Data("{}".utf8))};await model.refreshTasks()
        XCTAssertFalse(model.tasksLoaded);XCTAssertNotNil(model.tasksError);XCTAssertEqual(model.followUpTasks.count,1)
        StubProtocol.handler={_ in (401,["Content-Type":"application/json"],Data("{}".utf8))};await model.refreshTasks()
        XCTAssertNil(model.user);XCTAssertTrue(model.followUpTasks.isEmpty)
    }
    func testConfirmedDeletionRemainsRemovedWhenRefreshFails() async throws {
        let model=model(),item=try task();model.followUpTasks=[item]
        StubProtocol.handler={request in (request.httpMethod == "DELETE" ? 200:503,["Content-Type":"application/json"],Data((request.httpMethod == "DELETE" ? "{\"success\":true}":"{}").utf8))}
        try await model.changeTask(item,remove:true);XCTAssertTrue(model.followUpTasks.isEmpty);XCTAssertNotNil(model.tasksError)
    }
    func testConflictKeepsConfirmedTaskAndDoesNotInventCompletion() async throws {
        let model=model(),item=try task();model.followUpTasks=[item]
        StubProtocol.handler={_ in (409,["Content-Type":"application/json"],Data("{}".utf8))}
        do {try await model.changeTask(item);XCTFail()}catch{XCTAssertEqual(error as? APIError,.conflict)}
        XCTAssertNil(model.followUpTasks.first?.completedAt);XCTAssertFalse(model.tasksBusy)
    }
    func testLateTaskReadCannotRestorePreviousAccount() async throws {
        let config=URLSessionConfiguration.ephemeral;config.protocolClasses=[DelayedHistoryProtocol.self]
        let model=AppModel(api:APIClient(baseURL:URL(string:"https://example.test")!,vault:MemoryVault(),configuration:config))
        model.user=SessionUser(id:"old",name:nil,email:"old@example.test")
        DelayedHistoryProtocol.handler={_ in (Data("{\"tasks\":[\(Self.fixture)]}".utf8),0.2)}
        let load=Task { await model.refreshTasks() };try await Task.sleep(for:.milliseconds(30));model.useDemo();await load.value
        XCTAssertEqual(model.user?.id,"demo");XCTAssertTrue(model.followUpTasks.isEmpty);XCTAssertNil(model.tasksError)
    }
    func testTaskLabelsHaveBothLanguages() {
        for key in ["跟进任务","添加任务","编辑任务","保存任务","任务标题","任务备注","未完成任务","已逾期任务","待补截止时间","已完成任务","完成任务","重新打开任务","删除任务"] {
            XCTAssertNotEqual(L10n.string(key,locale:Locale(identifier:"en")),key)
            XCTAssertEqual(L10n.string(key,locale:Locale(identifier:"zh-Hans")),key)
        }
    }
}
