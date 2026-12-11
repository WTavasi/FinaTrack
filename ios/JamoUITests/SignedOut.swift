import XCTest

/// Launches the app and brings it to the Welcome screen the way a person would: a signed-in or
/// locked phone is signed out through the app's own buttons. No test-only shortcuts.
enum SignedOut {
    @MainActor
    static func launch(arguments: [String] = []) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments += arguments
        app.launch()

        let welcome = app.buttons["Continue with email"]
        let profile = app.buttons["Profile and Security Centre"]
        let lockSignOut = app.buttons["Sign out"]
        _ = welcome.waitForExistence(timeout: 5) || profile.exists || lockSignOut.exists

        if profile.exists {
            profile.tap()
            app.buttons["Sign out"].firstMatch.tap()
            confirmSignOut(app)
        } else if !welcome.exists, lockSignOut.exists {
            lockSignOut.tap()
            confirmSignOut(app)
        }
        XCTAssertTrue(welcome.waitForExistence(timeout: 10), "The app reaches the Welcome screen")
        return app
    }

    @MainActor
    private static func confirmSignOut(_ app: XCUIApplication) {
        let confirm = app.buttons.matching(identifier: "Sign out").element(boundBy: 1)
        if confirm.waitForExistence(timeout: 5) { confirm.tap() }
    }
}
