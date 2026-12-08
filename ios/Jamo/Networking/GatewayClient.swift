import Foundation

/// What can go wrong talking to the gateway. `server` carries a code from
/// docs/design/error-codes.md; anything else is `unexpected` (fail closed).
nonisolated enum GatewayError: Error, Equatable, Sendable {
    case notConfigured
    case offline
    case server(String)
    case unexpected

    static let unauthenticated = Self.server("unauthenticated")
}

/// How a request proves who sends it (ADR-0004).
nonisolated enum GatewayAuth: Sendable {
    /// Before sign-in: the device public key travels with the request.
    case deviceKey
    /// Signed in: the session token; the server finds the device key from the session.
    case session(token: String)
}

/// Sends signed requests to the gateway. Every request is signed with the device's Secure
/// Enclave key over method, path, timestamp, nonce and body hash (ADR-0004). No cookies, no
/// cache, no redirects.
nonisolated struct GatewayClient: Sendable {
    let baseURL: URL
    let keychain: Keychain
    let session: URLSession
    var now: @Sendable () -> Date = { Date() }

    init(baseURL: URL, keychain: Keychain = .app, session: URLSession = GatewayClient.makeSession()) {
        self.baseURL = baseURL
        self.keychain = keychain
        self.session = session
    }

    static func makeSession(protocolClasses: [AnyClass]? = nil) -> URLSession {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.urlCache = nil
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        configuration.timeoutIntervalForRequest = 15
        configuration.waitsForConnectivity = false
        if let protocolClasses { configuration.protocolClasses = protocolClasses }
        return URLSession(configuration: configuration, delegate: NoRedirects(), delegateQueue: nil)
    }

    func post<Response: Decodable>(
        _ path: String,
        body: some Encodable,
        auth: GatewayAuth,
        as _: Response.Type = Response.self
    ) async throws(GatewayError) -> Response {
        let encoded: Data
        do { encoded = try JSONEncoder().encode(body) } catch { throw .unexpected }
        return try decode(await send("POST", path, body: encoded, auth: auth))
    }

    func post(_ path: String, body: some Encodable, auth: GatewayAuth) async throws(GatewayError) {
        let encoded: Data
        do { encoded = try JSONEncoder().encode(body) } catch { throw .unexpected }
        _ = try await send("POST", path, body: encoded, auth: auth)
    }

    func post(_ path: String, auth: GatewayAuth) async throws(GatewayError) {
        _ = try await send("POST", path, body: Data(), auth: auth)
    }

    func post<Response: Decodable>(
        _ path: String,
        auth: GatewayAuth,
        as _: Response.Type = Response.self
    ) async throws(GatewayError) -> Response {
        try decode(await send("POST", path, body: Data(), auth: auth))
    }

    func get<Response: Decodable>(
        _ path: String,
        auth: GatewayAuth,
        as _: Response.Type = Response.self
    ) async throws(GatewayError) -> Response {
        try decode(await send("GET", path, body: Data(), auth: auth))
    }

    /// Builds the signed request. Separate from sending so tests can check it exactly.
    func signedRequest(_ method: String, _ path: String, body: Data, auth: GatewayAuth) throws(GatewayError) -> URLRequest {
        guard path.hasPrefix("/v1/"), let url = URL(string: path, relativeTo: baseURL) else { throw .unexpected }
        let timestamp = String(Int(now().timeIntervalSince1970))
        do {
            let nonce = try CryptoLayer.randomToken(byteCount: 16)
            let input = CryptoLayer.requestSigningInput(method: method, path: path, timestamp: timestamp, nonce: nonce, body: body)
            let signature = try CryptoLayer.signPayload(input, purpose: .request, keychain: keychain)
            var request = URLRequest(url: url)
            request.httpMethod = method
            request.setValue(timestamp, forHTTPHeaderField: "x-jamo-timestamp")
            request.setValue(nonce, forHTTPHeaderField: "x-jamo-nonce")
            request.setValue(signature.base64URL, forHTTPHeaderField: "x-jamo-signature")
            switch auth {
            case .deviceKey:
                request.setValue(try CryptoLayer.devicePublicKey(keychain: keychain), forHTTPHeaderField: "x-jamo-device-key")
            case let .session(token):
                request.setValue("Bearer \(token)", forHTTPHeaderField: "authorization")
            }
            if !body.isEmpty {
                request.setValue("application/json", forHTTPHeaderField: "content-type")
                request.httpBody = body
            }
            return request
        } catch {
            // No device key, or the Secure Enclave refused: the request cannot be proven.
            throw .unexpected
        }
    }

    private func send(_ method: String, _ path: String, body: Data, auth: GatewayAuth) async throws(GatewayError) -> Data {
        let request = try signedRequest(method, path, body: body, auth: auth)
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: request)
        } catch let error as URLError where Self.offlineCodes.contains(error.code) {
            throw .offline
        } catch {
            throw .unexpected
        }
        guard let http = response as? HTTPURLResponse else { throw .unexpected }
        if (200..<300).contains(http.statusCode) { return data }
        if let failure = try? JSONDecoder().decode(ErrorBody.self, from: data),
           failure.error.code.range(of: "^[a-z_]{1,40}$", options: .regularExpression) != nil {
            throw .server(failure.error.code)
        }
        throw .unexpected
    }

    private func decode<Response: Decodable>(_ data: Data) throws(GatewayError) -> Response {
        do { return try Self.decoder.decode(Response.self, from: data) } catch { throw .unexpected }
    }

    /// Dates are ISO 8601 in UTC, as the server writes them (with or without milliseconds).
    /// Anything else fails the whole response (fail closed).
    static let decoder: JSONDecoder = {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let text = try decoder.singleValueContainer().decode(String.self)
            if let date = try? Date.ISO8601FormatStyle(includingFractionalSeconds: true).parse(text) { return date }
            if let date = try? Date.ISO8601FormatStyle().parse(text) { return date }
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Not an ISO 8601 date"))
        }
        return decoder
    }()

    private static let offlineCodes: Set<URLError.Code> = [
        .notConnectedToInternet, .cannotConnectToHost, .cannotFindHost, .timedOut, .networkConnectionLost
    ]

}

/// `{"error":{"code":"..."}}`, the gateway's error shape (docs/design/error-codes.md).
private nonisolated struct ErrorBody: Decodable {
    let error: ErrorDetail
}

private nonisolated struct ErrorDetail: Decodable {
    let code: String
}

/// Refuses every redirect: the gateway never redirects, so one means something is wrong.
private final class NoRedirects: NSObject, URLSessionTaskDelegate, Sendable {
    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping @Sendable (URLRequest?) -> Void
    ) {
        completionHandler(nil)
    }
}
