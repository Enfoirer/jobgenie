import XCTest

@MainActor
final class OnboardingUITests: XCTestCase {
    override func setUpWithError() throws { continueAfterFailure = false }
    private func reveal(_ element: XCUIElement, in app: XCUIApplication) {
        for _ in 0..<6 { if element.exists && element.isHittable { return }; app.swipeUp() }
        XCTAssertTrue(element.exists && element.isHittable, app.debugDescription)
    }
    private func capture(_ app: XCUIApplication, _ name: String) {
        let image = XCTAttachment(screenshot: app.screenshot()); image.name = name; image.lifetime = .keepAlways; add(image)
    }
    private func login(_ app: XCUIApplication, email: String = "ios-acceptance@example.test") {
        XCTAssertTrue(app.textFields["login.email"].waitForExistence(timeout: 15),app.debugDescription)
        app.textFields["login.email"].tap(); app.textFields["login.email"].typeText(email)
        app.secureTextFields["login.password"].tap(); app.secureTextFields["login.password"].typeText("ios-local-test-password")
        app.buttons["login.submit"].tap()
        let ready = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
            app.buttons["jobs.add"].exists || app.buttons["onboarding.next"].exists
        }, object: nil)
        XCTAssertEqual(XCTWaiter.wait(for:[ready],timeout:25),.completed)
    }
    private func signOut(_ app: XCUIApplication, account: String, confirmation: String) {
        app.tabBars.buttons[account].tap(); reveal(app.buttons["account.signout"],in:app)
        app.buttons["account.signout"].tap(); app.buttons[confirmation].tap()
        XCTAssertTrue(app.buttons["login.submit"].waitForExistence(timeout: 15))
    }
    func testRealOnboardingAndEmptyPages() throws {
        guard let base = ProcessInfo.processInfo.environment["JOBGENIE_TEST_BASE_URL"] else { throw XCTSkip("Run isolated onboarding acceptance") }
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages","(en)","-AppleLocale","en_US","-jobgenie.language","en"]
        app.launchEnvironment["JOBGENIE_TEST_BASE_URL"] = base; app.launch(); login(app)
        XCTAssertTrue(app.buttons["onboarding.next"].waitForExistence(timeout: 15),app.debugDescription)
        XCTAssertGreaterThanOrEqual(app.buttons["onboarding.next"].frame.height,44)
        XCTAssertGreaterThanOrEqual(app.buttons["onboarding.skip"].frame.height,44)
        XCTAssertEqual(app.staticTexts["onboarding.heading"].label,"Track your applications")
        capture(app,"Onboarding automatic English")
        app.buttons["onboarding.next"].tap(); app.buttons["onboarding.back"].tap()
        XCTAssertEqual(app.staticTexts["onboarding.heading"].label,"Track your applications")
        app.buttons["onboarding.next"].tap(); app.buttons["onboarding.next"].tap()
        XCTAssertEqual(app.buttons["onboarding.create"].label,"Create your first application")
        app.buttons["onboarding.skip"].tap()
        reveal(app.buttons["jobs.empty.create"],in:app); capture(app,"Applications empty English")
        XCTAssertGreaterThanOrEqual(app.buttons["jobs.empty.create"].frame.height,44)
        XCTAssertTrue(app.staticTexts["Add a company and role to track progress, schedule interviews and link submitted documents."].exists)
        app.terminate(); app.launch()
        XCTAssertTrue(app.buttons["jobs.add"].waitForExistence(timeout: 20))
        XCTAssertFalse(app.buttons["onboarding.next"].exists)
        app.tabBars.buttons["Account"].tap(); reveal(app.buttons["language.picker"],in:app)
        app.buttons["language.picker"].tap(); app.buttons["简体中文"].tap()
        reveal(app.buttons["onboarding.open"],in:app); app.buttons["onboarding.open"].tap()
        XCTAssertTrue(app.buttons["onboarding.next"].waitForExistence(timeout: 10))
        XCTAssertEqual(app.staticTexts["onboarding.heading"].label,"管理你的求职申请")
        app.buttons["onboarding.next"].tap(); app.buttons["onboarding.next"].tap()
        XCTAssertEqual(app.buttons["onboarding.create"].label,"添加申请")
        capture(app,"Onboarding manual Chinese")
        app.buttons["onboarding.create"].tap()
        XCTAssertTrue(app.buttons["editor.save"].waitForExistence(timeout: 10),app.debugDescription)
        app.buttons["取消"].tap()
        reveal(app.buttons["jobs.empty.create"],in:app); app.buttons["jobs.empty.create"].tap()
        XCTAssertTrue(app.textFields["editor.company"].waitForExistence(timeout: 10))
        app.textFields["editor.company"].tap(); app.textFields["editor.company"].typeText("Native Guide")
        app.textFields["editor.position"].tap(); app.textFields["editor.position"].typeText("Engineer")
        app.buttons["editor.save"].tap(); XCTAssertTrue(app.buttons["editor.save"].waitForNonExistence(timeout: 15))
        XCTAssertFalse(app.buttons["jobs.empty.create"].exists)
        let archive = app.switches["jobs.archived"]; reveal(archive,in:app)
        archive.coordinate(withNormalizedOffset:CGVector(dx:0.93,dy:0.5)).tap()
        reveal(app.buttons["jobs.empty.switchArchive"],in:app); app.buttons["jobs.empty.switchArchive"].tap()
        reveal(app.buttons["jobs.filter"],in:app); app.buttons["jobs.filter"].tap(); app.buttons["未通过"].tap()
        reveal(app.buttons["jobs.empty.clearFilters"],in:app); app.buttons["jobs.empty.clearFilters"].tap()
        app.tabBars.buttons["日程"].tap()
        reveal(app.buttons["schedule.empty.applications"],in:app); capture(app,"Schedule empty Chinese")
        app.buttons["schedule.empty.applications"].tap(); XCTAssertTrue(app.tabBars.buttons["申请"].isSelected)
        app.tabBars.buttons["我的"].tap(); reveal(app.buttons["attachments.open"],in:app); app.buttons["attachments.open"].tap()
        XCTAssertTrue(app.buttons.matching(NSPredicate(format:"identifier == %@ AND label == %@","attachments.upload","上传第一份简历")).firstMatch.waitForExistence(timeout:10))
        reveal(app.buttons["attachments.upload"],in:app)
        XCTAssertGreaterThanOrEqual(app.buttons["attachments.upload"].frame.height,44)
        XCTAssertEqual(app.buttons["attachments.upload"].label,"上传第一份简历")
        capture(app,"Attachments empty Chinese")
        app.buttons["attachments.upload"].tap()
        let cancel = app.buttons.matching(NSPredicate(format:"label IN %@",["Cancel","取消"])).firstMatch
        XCTAssertTrue(cancel.waitForExistence(timeout:10),app.debugDescription); cancel.tap()
        app.navigationBars.buttons.element(boundBy:0).tap()
        signOut(app,account:"我的",confirmation:"确认退出")
        login(app,email:"ios-guide-second@example.test")
        XCTAssertTrue(app.buttons["onboarding.next"].waitForExistence(timeout:15))
        XCTAssertEqual(app.staticTexts["onboarding.heading"].label,"管理你的求职申请")
        capture(app,"Onboarding automatic Chinese")
        app.buttons["onboarding.next"].tap(); app.buttons["onboarding.next"].tap(); app.buttons["onboarding.create"].tap()
        XCTAssertTrue(app.buttons["editor.save"].waitForExistence(timeout:10)); app.buttons["取消"].tap()
        app.terminate(); app.launch(); XCTAssertTrue(app.buttons["jobs.add"].waitForExistence(timeout:20))
        XCTAssertFalse(app.buttons["onboarding.next"].exists)
        app.tabBars.buttons["Account"].tap(); reveal(app.buttons["onboarding.open"],in:app); app.buttons["onboarding.open"].tap()
        XCTAssertTrue(app.buttons["onboarding.next"].waitForExistence(timeout:10)); app.buttons["onboarding.close"].tap()
        signOut(app,account:"Account",confirmation:"Confirm sign out")
    }
    func testWebChangeVisibleAfterNativeRefresh() throws {
        guard let base = ProcessInfo.processInfo.environment["JOBGENIE_TEST_BASE_URL"] else { throw XCTSkip("Run isolated onboarding web-refresh acceptance") }
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages","(en)","-AppleLocale","en_US","-jobgenie.language","en"]
        app.launchEnvironment["JOBGENIE_TEST_BASE_URL"] = base; app.launch(); login(app)
        XCTAssertTrue(app.staticTexts["Native Guide Web"].waitForExistence(timeout:15),app.debugDescription)
        XCTAssertFalse(app.buttons["onboarding.next"].exists)
        reveal(app.staticTexts["Native Guide Web"],in:app)
        capture(app,"Web update visible in App")
        signOut(app,account:"Account",confirmation:"Confirm sign out")
    }
}
