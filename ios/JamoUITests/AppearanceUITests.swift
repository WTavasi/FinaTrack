import XCTest

/// DESIGN.md §16: the signed-out screens in dark mode and at the largest text size. Dark mode
/// uses the real Appearance setting (Profile), passed as a launch argument the way UserDefaults
/// reads any argument; nothing in the app checks for tests. Each screen is kept as a screenshot
/// in the test report, and its main action must stay reachable.
final class AppearanceUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testSignedOutScreensInDarkMode() throws {
        try walkSignedOutScreens(named: "Dark", arguments: ["-appearance", "dark"])
    }

    @MainActor
    func testSignedOutScreensInLightMode() throws {
        try walkSignedOutScreens(named: "Light", arguments: ["-appearance", "light"])
    }

    @MainActor
    func testSignedOutScreensAtLargestTextSize() throws {
        try walkSignedOutScreens(
            named: "Largest text",
            arguments: ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
        )
    }

    // MARK: Helpers

    /// Welcome, Sign in, Create your account and Can't sign in?, with the primary action checked
    /// on each one.
    @MainActor
    private func walkSignedOutScreens(named name: String, arguments: [String]) throws {
        let app = SignedOut.launch(arguments: arguments)
        keep(app, "\(name) – Welcome")
        XCTAssertTrue(app.buttons["welcome-email"].isHittable)

        app.buttons["welcome-email"].tap()
        XCTAssertTrue(app.textFields["signin-email"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Sign in"].isHittable, "The pinned action stays on screen")
        keep(app, "\(name) – Sign in")

        let createAccount = app.buttons["signin-create-account"]
        XCTAssertTrue(createAccount.waitForExistence(timeout: 5))
        createAccount.tap()
        XCTAssertTrue(app.textFields["signup-email"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Continue"].isHittable, "The pinned action stays on screen")
        keep(app, "\(name) – Create your account")

        app.navigationBars.buttons.element(boundBy: 0).tap()
        let recover = app.buttons["signin-recover"]
        XCTAssertTrue(recover.waitForExistence(timeout: 5))
        recover.tap()
        XCTAssertTrue(app.buttons["recover-with-device"].waitForExistence(timeout: 5))
        keep(app, "\(name) – Can't sign in")
    }

    @MainActor
    private func keep(_ app: XCUIApplication, _ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
