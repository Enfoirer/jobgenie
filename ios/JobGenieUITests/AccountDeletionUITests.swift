import XCTest

@MainActor
final class AccountDeletionUITests: XCTestCase {
    override func setUpWithError() throws { continueAfterFailure = false }
    private func reveal(_ element: XCUIElement, _ app: XCUIApplication) {
        for _ in 0..<8 { if element.exists && element.isHittable { return }; app.swipeUp() }
        XCTAssertTrue(element.exists && element.isHittable, app.debugDescription)
    }
    private func capture(_ app: XCUIApplication, _ name: String) {
        let item = XCTAttachment(screenshot: app.screenshot()); item.name = name; item.lifetime = .keepAlways; add(item)
    }
    func testRealAccountDeletionConfirmationFailureCleanupAndRelaunch() throws {
        guard let base = ProcessInfo.processInfo.environment["JOBGENIE_TEST_BASE_URL"] else { throw XCTSkip("Run isolated account deletion acceptance") }
        let app = XCUIApplication(); app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-jobgenie.language", "en"]
        app.launchEnvironment["JOBGENIE_TEST_BASE_URL"] = base; app.launch()
        XCTAssertTrue(app.textFields["login.email"].waitForExistence(timeout: 15))
        app.textFields["login.email"].tap(); app.textFields["login.email"].typeText("ios-acceptance@example.test")
        app.secureTextFields["login.password"].tap(); app.secureTextFields["login.password"].typeText("ios-local-test-password"); app.buttons["login.submit"].tap()
        XCTAssertTrue(app.buttons["jobs.add"].waitForExistence(timeout: 20)); app.tabBars.buttons["Account"].tap()
        reveal(app.buttons["account.delete.open"], app); app.buttons["account.delete.open"].tap()
        let password = app.secureTextFields["account.delete.password"], phrase = app.textFields["account.delete.confirmation"], submit = app.buttons["account.delete.submit"]
        XCTAssertTrue(password.waitForExistence(timeout: 10)); XCTAssertFalse(submit.isEnabled)
        password.tap(); password.typeText("wrong-password"); phrase.tap(); phrase.typeText("DELETE"); submit.tap()
        XCTAssertTrue(app.buttons.matching(identifier: "account.delete.final").firstMatch.waitForExistence(timeout: 5)); capture(app, "Native account deletion confirmation")
        app.buttons["Cancel"].tap(); XCTAssertTrue(password.exists)
        password.tap(); password.typeText("wrong-password"); submit.tap(); app.buttons.matching(identifier: "account.delete.final").firstMatch.tap()
        XCTAssertTrue(app.staticTexts["Current password is incorrect."].waitForExistence(timeout: 15)); capture(app, "Native account deletion error")
        password.tap(); password.typeText("ios-local-test-password"); submit.tap(); app.buttons.matching(identifier: "account.delete.final").firstMatch.tap()
        XCTAssertTrue(app.buttons["login.submit"].waitForExistence(timeout: 20)); capture(app, "Native account deletion completed")
        app.terminate(); app.launch(); XCTAssertTrue(app.buttons["login.submit"].waitForExistence(timeout: 15))
    }
}
