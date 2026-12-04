import XCTest

@MainActor
final class DataExportUITests: XCTestCase {
    override func setUpWithError() throws { continueAfterFailure = false }
    private func reveal(_ element: XCUIElement, _ app: XCUIApplication) {
        for _ in 0..<6 { if element.exists && element.isHittable { return }; app.swipeUp() }
        XCTAssertTrue(element.exists && element.isHittable, app.debugDescription)
    }
    private func capture(_ app: XCUIApplication, _ name: String) {
        let item = XCTAttachment(screenshot: app.screenshot()); item.name = name; item.lifetime = .keepAlways; add(item)
    }
    func testRealCSVSaveScopeCancelAndLanguages() throws {
        guard let base = ProcessInfo.processInfo.environment["JOBGENIE_TEST_BASE_URL"] else { throw XCTSkip("Run isolated export acceptance") }
        let app = XCUIApplication(); app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-jobgenie.language", "en"]
        app.launchEnvironment["JOBGENIE_TEST_BASE_URL"] = base; app.launch()
        XCTAssertTrue(app.textFields["login.email"].waitForExistence(timeout: 15))
        app.textFields["login.email"].tap(); app.textFields["login.email"].typeText("ios-acceptance@example.test")
        app.secureTextFields["login.password"].tap(); app.secureTextFields["login.password"].typeText("ios-local-test-password"); app.buttons["login.submit"].tap()
        XCTAssertTrue(app.buttons["jobs.add"].waitForExistence(timeout: 20))
        app.tabBars.buttons["Account"].tap(); reveal(app.buttons["export.open"], app); app.buttons["export.open"].tap()
        XCTAssertTrue(app.buttons["export.applications"].waitForExistence(timeout: 10))
        app.buttons["export.zone"].tap(); app.buttons["UTC"].tap()
        for kind in ["applications", "history", "tasks"] {
            let button = app.buttons["export.\(kind)"]; reveal(button, app); button.tap()
            XCTAssertTrue(app.buttons["Save"].waitForExistence(timeout: 20), app.debugDescription)
            if kind == "applications" { capture(app, "Native CSV file destination") }
            XCTAssertTrue(app.buttons["Save"].isEnabled, app.debugDescription); app.buttons["Save"].tap()
            if app.buttons["Replace"].waitForExistence(timeout: 1) { app.buttons["Replace"].tap() }
            XCTAssertTrue(app.buttons["Save"].waitForNonExistence(timeout: 15))
            XCTAssertTrue(app.staticTexts["CSV saved. You manage the saved copy."].waitForExistence(timeout: 10), app.debugDescription)
        }
        capture(app, "Native CSV export English")
        app.buttons["export.applications"].tap(); XCTAssertTrue(app.buttons["Save"].waitForExistence(timeout: 15))
        if !app.buttons["Cancel"].exists { app.buttons["Browse"].tap() }
        XCTAssertTrue(app.buttons["Cancel"].waitForExistence(timeout: 10), app.debugDescription); app.buttons["Cancel"].tap()
        XCTAssertTrue(app.buttons["Save"].waitForNonExistence(timeout: 10)); XCTAssertTrue(app.buttons["export.applications"].isEnabled)
        app.buttons["export.scope"].tap(); app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "Native Export Fixture")).firstMatch.tap()
        app.buttons["export.applications"].tap(); XCTAssertTrue(app.buttons["Save"].waitForExistence(timeout: 15)); app.buttons["Save"].tap()
        XCTAssertTrue(app.staticTexts["CSV saved. You manage the saved copy."].waitForExistence(timeout: 10))
        app.navigationBars.buttons.firstMatch.tap(); reveal(app.buttons["language.picker"], app); app.buttons["language.picker"].tap(); app.buttons["简体中文"].tap()
        reveal(app.buttons["export.open"], app); app.buttons["export.open"].tap(); XCTAssertEqual(app.buttons["export.tasks"].label, "导出跟进任务 CSV")
        capture(app, "Native CSV export Chinese")
        app.navigationBars.buttons.firstMatch.tap(); reveal(app.buttons["account.signout"], app); app.buttons["account.signout"].tap(); app.buttons["确认退出"].tap()
        XCTAssertTrue(app.buttons["login.submit"].waitForExistence(timeout: 15))
    }
}
