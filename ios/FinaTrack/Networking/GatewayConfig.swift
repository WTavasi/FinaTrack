import Foundation

/// Where the gateway is (DESIGN.md §9.6). Set per build configuration in `ios/Config/Info.plist`
/// through the `GATEWAY_URL` build setting: Debug points at the local stack, Release has none
/// until hosting exists, so a Release build cannot sign in at all (fail closed).
nonisolated enum GatewayConfig {
    static let infoKey = "FTGatewayURL"

    static var current: URL? {
        validated(Bundle.main.object(forInfoDictionaryKey: infoKey) as? String)
    }

    /// HTTPS only. Plain HTTP is accepted solely in Debug builds and solely for the loopback
    /// address, where App Transport Security also allows it; nothing else is ever exempt.
    static func validated(_ text: String?, allowLoopbackHTTP: Bool = isDebug) -> URL? {
        guard let text, !text.isEmpty, let components = URLComponents(string: text),
              let scheme = components.scheme?.lowercased(), let host = components.host?.lowercased(),
              components.user == nil, components.password == nil, components.query == nil, components.fragment == nil,
              components.path.isEmpty || components.path == "/",
              let url = components.url else { return nil }
        switch scheme {
        case "https": return url
        case "http" where allowLoopbackHTTP && ["127.0.0.1", "localhost"].contains(host): return url
        default: return nil
        }
    }

    #if DEBUG
    static let isDebug = true
    #else
    static let isDebug = false
    #endif
}
