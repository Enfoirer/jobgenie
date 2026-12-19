import XCTest

@MainActor
final class PinUITests: XCTestCase {
    override func setUpWithError() throws { continueAfterFailure = false }
    private func application() throws -> XCUIApplication {
        guard let base = ProcessInfo.processInfo.environment["JOBGENIE_TEST_BASE_URL"] else { throw XCTSkip("Run isolated pin acceptance") }
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages","(en)","-AppleLocale","en_US","-jobgenie.language","en"]
        app.launchEnvironment["JOBGENIE_TEST_BASE_URL"] = base; app.launch()
        if app.textFields["login.email"].waitForExistence(timeout: 5) {
            app.textFields["login.email"].tap(); app.textFields["login.email"].typeText("ios-acceptance@example.test")
            app.secureTextFields["login.password"].tap(); app.secureTextFields["login.password"].typeText("ios-local-test-password")
            app.buttons["login.submit"].tap()
        }
        XCTAssertTrue(app.buttons["jobs.add"].waitForExistence(timeout: 20))
        return app
    }
    private func rows(_ app: XCUIApplication) -> XCUIElementQuery {
        app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'job.' AND NOT identifier BEGINSWITH 'job.pin.'"))
    }
    private func alphaPin(_ app: XCUIApplication) -> XCUIElement {
        let row = rows(app).matching(NSPredicate(format: "label CONTAINS 'Pin Alpha'")).firstMatch
        for _ in 0..<5 { if row.exists && row.isHittable { break }; app.swipeUp() }
        XCTAssertTrue(row.exists && row.isHittable,app.debugDescription)
        return app.buttons["job.pin." + row.identifier.dropFirst(4)]
    }
    func testNativePinAndRelaunch() throws {
        let app = try application()
        XCTAssertTrue(rows(app).firstMatch.label.contains("Pin Beta"))
        let pin = alphaPin(app)
        XCTAssertEqual(pin.label,"Pin application"); pin.tap()
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "identifier == %@ AND label == %@",pin.identifier,"Unpin application")).firstMatch.waitForExistence(timeout: 15))
        for _ in 0..<3 { app.swipeDown() }
        XCTAssertTrue(rows(app).firstMatch.label.contains("Pin Alpha"))
        app.swipeUp()
        let image = XCTAttachment(screenshot:app.screenshot()); image.name="Pinned application English";image.lifetime = .keepAlways;add(image)
        app.terminate(); app.launch()
        XCTAssertTrue(alphaPin(app).waitForExistence(timeout:15)); XCTAssertEqual(alphaPin(app).label,"Unpin application")
        XCTAssertTrue(rows(app).firstMatch.label.contains("Pin Alpha"))
    }
    func testWebUnpinAndNativeRepin() throws {
        let app = try application()
        XCTAssertTrue(rows(app).firstMatch.label.contains("Pin Beta"))
        let pin = alphaPin(app)
        XCTAssertEqual(pin.label,"Pin application")
        pin.tap()
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "identifier == %@ AND label == %@",pin.identifier,"Unpin application")).firstMatch.waitForExistence(timeout: 15))
        app.tabBars.buttons["Account"].tap()
        let signout = app.buttons["account.signout"]
        for _ in 0..<8 { if signout.isHittable { break }; app.swipeUp() }
        signout.tap(); app.buttons["Confirm sign out"].tap()
        XCTAssertTrue(app.textFields["login.email"].waitForExistence(timeout:15))
        app.terminate(); app.launch(); XCTAssertTrue(app.textFields["login.email"].waitForExistence(timeout:15))
    }
}
