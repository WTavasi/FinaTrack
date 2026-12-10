import XCTest

/// These run against the real app with no test-only shortcuts: a signed-in phone is first
/// signed out the way a person would do it.
final class AppShellUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testWelcomeOffersEmailAndRecovery() throws {
        let app = launchSignedOut()
        XCTAssertTrue(app.buttons["Continue with email"].exists)
        XCTAssertTrue(app.buttons["Can't sign in?"].exists)
    }

    @MainActor
    func testSignInNeedsEveryField() throws {
        let app = launchSignedOut()
        app.buttons["Continue with email"].tap()

        let email = app.textFields["signin-email"]
        XCTAssertTrue(email.waitForExistence(timeout: 5))
        let submit = app.buttons["Sign in"]
        XCTAssertFalse(submit.isEnabled, "Nothing entered yet")

        type("amina@example.com", into: email)
        type("copper lantern drifts quietly", into: app.secureTextFields["signin-password"])
        XCTAssertFalse(submit.isEnabled, "No authenticator code yet")

        let code = app.textFields["digits-field"]
        type("12345", into: code)
        XCTAssertFalse(submit.isEnabled, "Five digits is not a code")
        code.typeText("6")
        XCTAssertTrue(submit.isEnabled)
    }

    @MainActor
    func testCreateAccountAsksForDetailsFirst() throws {
        let app = launchSignedOut()
        app.buttons["Continue with email"].tap()
        let createAccount = app.buttons["signin-create-account"]
        XCTAssertTrue(createAccount.waitForExistence(timeout: 5))
        createAccount.tap()
        XCTAssertTrue(app.textFields["signup-email"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.textFields["signup-name"].exists)
        XCTAssertTrue(app.descendants(matching: .any)["signup-country"].exists)
        XCTAssertTrue(app.descendants(matching: .any)["signup-currency"].exists)
    }

    @MainActor
    func testLargestAccessibilityTextSize() throws {
        let app = launchSignedOut(arguments: ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"])
        app.buttons["Continue with email"].tap()
        XCTAssertTrue(app.textFields["signin-email"].waitForExistence(timeout: 5), "The button stays reachable")
        XCTAssertTrue(app.buttons["Sign in"].exists, "The pinned action stays on screen")
    }

    // MARK: Helpers

    @MainActor
    private func launchSignedOut(arguments: [String] = []) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments += arguments
        app.launch()

        let createAccount = app.buttons["Continue with email"]
        let profile = app.buttons["Profile and Security Centre"]
        let lockSignOut = app.buttons["Sign out"]
        _ = createAccount.waitForExistence(timeout: 5) || profile.exists || lockSignOut.exists

        if profile.exists {
            profile.tap()
            app.buttons["Sign out"].firstMatch.tap()
            confirmSignOut(app)
        } else if !createAccount.exists, lockSignOut.exists {
            lockSignOut.tap()
            confirmSignOut(app)
        }
        XCTAssertTrue(createAccount.waitForExistence(timeout: 10), "The app reaches the Welcome screen")
        return app
    }

    /// Taps until the field has the keyboard, then types; a tap during a keyboard animation can miss.
    @MainActor
    private func type(_ text: String, into element: XCUIElement) {
        for _ in 0..<3 {
            element.tap()
            if (element.value(forKey: "hasKeyboardFocus") as? Bool) == true { break }
        }
        element.typeText(text)
    }

    @MainActor
    private func confirmSignOut(_ app: XCUIApplication) {
        let confirm = app.buttons.matching(identifier: "Sign out").element(boundBy: 1)
        if confirm.waitForExistence(timeout: 5) { confirm.tap() }
    }
}
