import XCTest
@testable import JobGenie

@MainActor
final class TagTests: XCTestCase {
    func testNormalizationMatchesSharedServerPolicy() throws {
        XCTAssertEqual(try ApplicationTags.normalize([" Referral ","REFERRAL","远程","Cafe\u{0301}","Café","Remote  Work","👩‍💻"]),["Referral","远程","Café","Remote Work","👩‍💻"])
        for tags in [[""],["a\nb"],["a\u{0085}b"],[String(repeating:"a",count:31)],[String(repeating:"😀",count:16)],Array(repeating:"Remote",count:11)] { XCTAssertThrowsError(try ApplicationTags.normalize(tags)) }
        XCTAssertNoThrow(try ApplicationTags.normalize([String(repeating:"😀",count:15)]))
        let ten=(0..<10).map{"Tag\($0)"};XCTAssertEqual(try ApplicationTags.appending("tag0",to:ten),ten)
    }
    func testLegacyDecodeExactFilterAndNormalizedDraftEncoding() throws {
        let raw = #"{"_id":"a","company":"Acme","position":"Engineer","status":"applied","dateApplied":"2026-10-01T00:00:00Z"}"#
        var job=try JSONDecoder.jobGenie.decode(Job.self,from:Data(raw.utf8));XCTAssertTrue(job.labels.isEmpty)
        XCTAssertFalse(ApplicationTags.matches(job,selected:"Remote"));XCTAssertTrue(ApplicationTags.matches(job,selected:nil))
        job.tags=["Remote","重点"];XCTAssertTrue(ApplicationTags.matches(job,selected:"REMOTE"));XCTAssertFalse(ApplicationTags.matches(job,selected:"Rem"))
        var draft=JobDraft(job:job);draft.tags=[" Remote ","REMOTE","远程"]
        let body=try JSONSerialization.jsonObject(with:JSONEncoder().encode(draft.normalized)) as! [String:Any]
        XCTAssertEqual(body["tags"] as? [String],["Remote","远程"]);XCTAssertNil(draft.validationMessage)
        draft.tags=[String(repeating:"a",count:31)];XCTAssertNotNil(draft.validationMessage)
    }
    func testDemoEditingAndClearPreservePinAndHistory() async throws {
        let c=URLSessionConfiguration.ephemeral;c.protocolClasses=[StubProtocol.self]
        let m=AppModel(api:APIClient(baseURL:URL(string:"https://example.test")!,vault:MemoryVault(),configuration:c));m.useDemo()
        try await m.setPinned(true,jobID:"demo-1")
        let before=m.histories;var draft=JobDraft(job:m.jobs[0]);draft.tags=["Remote","内推"]
        try await m.save(draft,id:"demo-1");XCTAssertEqual(m.jobs[0].labels,["Remote","内推"]);XCTAssertTrue(m.jobs[0].isPinned);XCTAssertEqual(m.histories,before)
        draft.tags=[];try await m.save(draft,id:"demo-1");XCTAssertTrue(m.jobs[0].labels.isEmpty)
        await m.signOut();XCTAssertTrue(m.jobs.isEmpty)
    }
    func testChoicesKeepMissingSelectionWithoutMixingCaseAndLabelsAreLocalized() {
        var job=Job(id:"1",company:"A",position:"B",status:.applied,dateApplied:.now);job.tags=["Remote","REMOTE"]
        XCTAssertEqual(ApplicationTags.choices([job],keeping:"Priority"),["Priority","Remote"])
        job.tags=["REMOTE"];XCTAssertEqual(ApplicationTags.choices([job],keeping:"Remote"),["Remote"])
        for key in ["标签","全部标签","新标签","添加标签",ApplicationTags.limitMessage] { XCTAssertNotEqual(L10n.string(key,locale:Locale(identifier:"en")),key) }
    }
    func testFailedNativeWritePreservesSavedTagsAndPin() async throws {
        let c=URLSessionConfiguration.ephemeral;c.protocolClasses=[StubProtocol.self]
        let m=AppModel(api:APIClient(baseURL:URL(string:"https://example.test")!,vault:MemoryVault(),configuration:c))
        m.user=SessionUser(id:"owner",name:nil,email:"owner@example.test")
        let job=Job(id:"a",company:"Acme",position:"Engineer",status:.applied,dateApplied:.now,pinned:true,tags:["Referral"])
        m.jobs=[job];var draft=JobDraft(job:job);draft.tags=["Remote"]
        StubProtocol.handler={_ in (503,["Content-Type":"application/json"],Data("{}".utf8))}
        do { try await m.save(draft,id:job.id);XCTFail() } catch { }
        XCTAssertEqual(m.jobs,[job])
    }
}
