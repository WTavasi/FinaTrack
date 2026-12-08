import SwiftUI

@main
struct FinaTrackApp: App {
    @State private var session = AppSession.live()

    var body: some Scene {
        WindowGroup {
            RootView(session: session)
        }
    }
}
