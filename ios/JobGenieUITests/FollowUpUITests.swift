import XCTest

@MainActor
final class FollowUpUITests: XCTestCase {
    override func setUpWithError() throws { continueAfterFailure = false }
    private func reveal(_ element: XCUIElement, _ app: XCUIApplication) {
        for _ in 0..<6 { if element.exists && element.isHittable { return }; app.swipeUp() }
        XCTAssertTrue(element.exists && element.isHittable,app.debugDescription)
    }
    private func image(_ app: XCUIApplication, _ name: String) {
        let capture=XCTAttachment(screenshot:app.screenshot());capture.name=name;capture.lifetime = .keepAlways;add(capture)
    }
    private func application() throws -> XCUIApplication {
        guard let base=ProcessInfo.processInfo.environment["JOBGENIE_TEST_BASE_URL"] else {throw XCTSkip("Run isolated tasks acceptance")}
        let app=XCUIApplication();app.launchArguments=["-AppleLanguages","(en)","-AppleLocale","en_US","-jobgenie.language","en"]
        app.launchEnvironment["JOBGENIE_TEST_BASE_URL"]=base;app.launch()
        if app.textFields["login.email"].waitForExistence(timeout:5) {
            app.textFields["login.email"].tap();app.textFields["login.email"].typeText("ios-acceptance@example.test")
            app.secureTextFields["login.password"].tap();app.secureTextFields["login.password"].typeText("ios-local-test-password");app.buttons["login.submit"].tap()
        }
        XCTAssertTrue(app.buttons["jobs.add"].waitForExistence(timeout:20),app.debugDescription);return app
    }
    private func tasks(_ app: XCUIApplication) {
        app.buttons.matching(NSPredicate(format:"identifier BEGINSWITH %@","job.")).firstMatch.tap()
        reveal(app.buttons["job.tasks"],app);app.buttons["job.tasks"].tap()
        XCTAssertTrue(app.buttons["tasks.add"].waitForExistence(timeout:10))
    }
    private func signOut(_ app: XCUIApplication) {
        app.tabBars.buttons["Account"].tap();reveal(app.buttons["account.signout"],app);app.buttons["account.signout"].tap();app.buttons["Confirm sign out"].tap()
        XCTAssertTrue(app.buttons["login.submit"].waitForExistence(timeout:15))
    }
    func testRealTaskLifecycleAndRelaunch() throws {
        let app=try application();tasks(app)
        app.buttons["tasks.add"].tap();XCTAssertTrue(app.textFields["taskEditor.title"].waitForExistence(timeout:10))
        app.textFields["taskEditor.title"].tap();app.textFields["taskEditor.title"].typeText("Native follow-up")
        app.textFields["taskEditor.notes"].tap();app.textFields["taskEditor.notes"].typeText("Ask about next steps")
        let due=app.switches["taskEditor.hasTime"];reveal(due,app);due.coordinate(withNormalizedOffset:CGVector(dx:0.93,dy:0.5)).tap()
        app.buttons["taskEditor.save"].tap();XCTAssertTrue(app.buttons["taskEditor.save"].waitForNonExistence(timeout:20))
        XCTAssertTrue(app.staticTexts["Native follow-up"].waitForExistence(timeout:10));image(app,"Native task English")
        app.terminate();app.launch();XCTAssertTrue(app.buttons["jobs.add"].waitForExistence(timeout:20));tasks(app)
        XCTAssertTrue(app.staticTexts["Native follow-up"].waitForExistence(timeout:10))
        let complete=app.buttons.matching(NSPredicate(format:"identifier BEGINSWITH %@","task.complete.")).firstMatch;reveal(complete,app);complete.tap()
        XCTAssertTrue(app.staticTexts["tasks.empty"].waitForExistence(timeout:15))
        app.buttons["tasks.filter"].tap();app.buttons["Completed tasks"].tap()
        XCTAssertTrue(app.staticTexts["Native follow-up"].waitForExistence(timeout:10));reveal(complete,app);complete.tap()
        app.buttons["tasks.filter"].tap();app.buttons["Open tasks"].tap()
        XCTAssertTrue(app.staticTexts["Native follow-up"].waitForExistence(timeout:10))
        let edit=app.buttons.matching(NSPredicate(format:"identifier BEGINSWITH %@","task.edit.")).firstMatch;reveal(edit,app);edit.tap()
        XCTAssertTrue(app.buttons["taskEditor.save"].waitForExistence(timeout:10))
        let clear=app.switches["taskEditor.hasTime"];reveal(clear,app);clear.coordinate(withNormalizedOffset:CGVector(dx:0.93,dy:0.5)).tap()
        app.buttons["taskEditor.save"].tap();XCTAssertTrue(app.buttons["taskEditor.save"].waitForNonExistence(timeout:20))
        XCTAssertTrue(app.staticTexts["Needs a deadline"].exists)
        // The global Schedule entry reaches the same task records.
        app.tabBars.buttons["Schedule"].tap();reveal(app.buttons["tasks.open"],app);app.buttons["tasks.open"].tap()
        XCTAssertTrue(app.staticTexts["Native follow-up"].waitForExistence(timeout:10))
        app.buttons["tasks.add"].tap();XCTAssertTrue(app.buttons["taskEditor.job"].waitForExistence(timeout:10));app.buttons["Cancel"].tap()
        signOut(app)
    }
    func testWebTaskEditAndNativeDelete() throws {
        let app=try application();tasks(app)
        XCTAssertTrue(app.staticTexts["Web changed follow-up"].waitForExistence(timeout:15),app.debugDescription);image(app,"Web task update in App")
        let remove=app.buttons.matching(NSPredicate(format:"identifier BEGINSWITH %@","task.delete.")).firstMatch;reveal(remove,app);remove.tap();app.buttons["Confirm delete task"].tap()
        XCTAssertTrue(app.staticTexts["tasks.empty"].waitForExistence(timeout:15));signOut(app)
    }
}
