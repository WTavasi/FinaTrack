import XCTest

final class AppShellUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testTabsAndEmptyStates() throws {
        let app = XCUIApplication()
        app.launch()

        XCTAssertTrue(app.staticTexts["Net worth"].waitForExistence(timeout: 10))

        let tabs: [(tab: String, emptyTitle: String)] = [
            ("Accounts", "No accounts yet"),
            ("Activity", "No activity yet"),
            ("Invest", "No investments yet")
        ]
        for (tab, emptyTitle) in tabs {
            app.tabBars.buttons[tab].tap()
            XCTAssertTrue(app.staticTexts[emptyTitle].waitForExistence(timeout: 5), "\(tab) shows its empty state")
        }

        app.tabBars.buttons["Home"].tap()
        app.buttons["Profile and Security Centre"].tap()
        XCTAssertTrue(app.staticTexts["Security Centre"].waitForExistence(timeout: 5))
        app.buttons["Done"].tap()
    }

    @MainActor
    func testLargestAccessibilityTextSize() throws {
        let app = XCUIApplication()
        app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
        app.launch()
        XCTAssertTrue(app.staticTexts["Net worth"].waitForExistence(timeout: 10))
    }
}
