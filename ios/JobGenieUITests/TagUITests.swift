import XCTest

@MainActor
final class TagUITests: XCTestCase {
    override func setUpWithError() throws { continueAfterFailure = false }
    private func application() throws -> XCUIApplication {
        guard let base=ProcessInfo.processInfo.environment["JOBGENIE_TEST_BASE_URL"] else { throw XCTSkip("Run isolated tags acceptance") }
        let app=XCUIApplication();app.launchArguments=["-AppleLanguages","(en)","-AppleLocale","en_US","-jobgenie.language","en"]
        app.launchEnvironment["JOBGENIE_TEST_BASE_URL"]=base;app.launch()
        if app.textFields["login.email"].waitForExistence(timeout:5) {
            app.textFields["login.email"].tap();app.textFields["login.email"].typeText("ios-acceptance@example.test")
            app.secureTextFields["login.password"].tap();app.secureTextFields["login.password"].typeText("ios-local-test-password");app.buttons["login.submit"].tap()
        }
        XCTAssertTrue(app.buttons["jobs.add"].waitForExistence(timeout:20));return app
    }
    private func reveal(_ element:XCUIElement,_ app:XCUIApplication,up:Bool=true) {
        for _ in 0..<6 { if element.exists && element.isHittable { return };if up { app.swipeUp() } else { app.swipeDown() } }
        XCTAssertTrue(element.exists && element.isHittable,app.debugDescription)
    }
    private func detail(_ app:XCUIApplication) {
        let row=app.buttons.matching(NSPredicate(format:"identifier BEGINSWITH 'job.' AND NOT identifier BEGINSWITH 'job.pin.' AND label CONTAINS 'Tagged Application'")).firstMatch
        reveal(row,app);row.tap();XCTAssertTrue(app.buttons["job.edit"].waitForExistence(timeout:10))
    }
    private func edit(_ app:XCUIApplication) {
        app.buttons["job.edit"].tap();XCTAssertTrue(app.buttons["editor.save"].waitForExistence(timeout:10));reveal(app.textFields["editor.tagInput"],app)
    }
    func testNativeTagsEditFilterAndRelaunch() throws {
        let app=try application();detail(app);edit(app)
        let remove=app.buttons["editor.removeTag.Referral"];reveal(remove,app);remove.tap()
        let input=app.textFields["editor.tagInput"];reveal(input,app);input.tap();input.typeText("Remote");app.buttons["editor.addTag"].tap()
        input.tap();input.typeText("Priority");app.buttons["editor.save"].tap()
        XCTAssertTrue(app.buttons["editor.save"].waitForNonExistence(timeout:15));XCTAssertTrue(app.staticTexts["Remote"].waitForExistence(timeout:10));XCTAssertTrue(app.staticTexts["Priority"].exists)
        let image=XCTAttachment(screenshot:app.screenshot());image.name="Native application tags English";image.lifetime = .keepAlways;add(image)
        app.terminate();app.launch();detail(app);XCTAssertTrue(app.staticTexts["Priority"].waitForExistence(timeout:15))
        app.navigationBars.buttons.element(boundBy:0).tap()
        let picker=app.buttons["jobs.tagFilter"];reveal(picker,app,up:false);picker.tap();app.buttons["Remote"].tap()
        let rows=app.buttons.matching(NSPredicate(format:"identifier BEGINSWITH 'job.' AND NOT identifier BEGINSWITH 'job.pin.'"))
        reveal(rows.firstMatch,app);XCTAssertTrue(rows.firstMatch.label.contains("Tagged Application"))
        XCTAssertFalse(app.staticTexts["Untagged Application"].exists)
    }
    func testWebTagsRefreshAndNativeClear() throws {
        let app=try application();detail(app)
        XCTAssertTrue(app.staticTexts["内推"].waitForExistence(timeout:15));XCTAssertTrue(app.staticTexts["Remote"].exists);XCTAssertFalse(app.staticTexts["Priority"].exists)
        edit(app)
        for tag in ["Remote","内推"] { let remove=app.buttons["editor.removeTag.\(tag)"];reveal(remove,app);remove.tap() }
        app.buttons["editor.save"].tap();XCTAssertTrue(app.buttons["editor.save"].waitForNonExistence(timeout:15));XCTAssertTrue(app.staticTexts["No tags"].waitForExistence(timeout:10))
        app.terminate();app.launch();detail(app);XCTAssertTrue(app.staticTexts["No tags"].waitForExistence(timeout:15))
    }
}
