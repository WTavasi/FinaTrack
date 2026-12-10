import SwiftUI

@main
struct JamoApp: App {
    @State private var session = AppSession.live()
    @AppStorage(AppearancePreference.storageKey) private var appearance = AppearancePreference.system

    var body: some Scene {
        WindowGroup {
            RootView(session: session)
                .onAppear { AppearancePreference.apply(appearance) }
                .onChange(of: appearance) { _, preference in AppearancePreference.apply(preference) }
        }
    }
}
