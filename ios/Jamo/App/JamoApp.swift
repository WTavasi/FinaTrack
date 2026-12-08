import SwiftUI

@main
struct JamoApp: App {
    @State private var session = AppSession.live()

    var body: some Scene {
        WindowGroup {
            RootView(session: session)
        }
    }
}
