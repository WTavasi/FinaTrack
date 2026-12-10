import CryptoKit
import Foundation

/// ADR-0030: what a person would read off their mail and authenticator app, for UI tests that
/// run against the local Compose stack. This folder is the only test code allowed CryptoKit
/// (HMAC for TOTP only) and plain HTTP (Mailpit at 127.0.0.1:8025 only). Nothing here ships.
enum LiveStack {
    private static let mailpit = "http://127.0.0.1:8025/"

    /// True when the local stack's mail catcher answers; the tests skip otherwise.
    static func isRunning() async -> Bool {
        guard let url = URL(string: mailpit + "api/v1/info") else { return false }
        var request = URLRequest(url: url)
        request.timeoutInterval = 2
        let status = try? await (URLSession.shared.data(for: request).1 as? HTTPURLResponse)?.statusCode
        return status == 200
    }

    /// The six-digit code in the newest email to `address` with this subject, captured by Mailpit.
    static func emailedCode(to address: String, subject: String, pattern: String) async throws -> String {
        let regex = try Regex(pattern)
        for _ in 0..<30 {
            for id in try await messageIds(to: address, subject: subject) {
                let message: MailpitMessage = try await get("api/v1/message/\(id)")
                if let match = message.text.firstMatch(of: regex), let code = match.output[1].substring {
                    return String(code)
                }
            }
            try await Task.sleep(for: .milliseconds(500))
        }
        throw LiveStackError.noEmail
    }

    // MARK: TOTP (RFC 6238: 30-second steps, six digits, HMAC-SHA1)

    static func step(at date: Date = .now) -> UInt64 { UInt64(date.timeIntervalSince1970) / 30 }

    static func totp(secret: String, step: UInt64) throws -> String {
        let key = try base32Decode(secret)
        let counter = withUnsafeBytes(of: step.bigEndian) { Data($0) }
        let mac = Array(HMAC<Insecure.SHA1>.authenticationCode(for: counter, using: SymmetricKey(data: key)))
        let offset = Int(mac[mac.count - 1] & 0x0f)
        let value = (UInt32(mac[offset] & 0x7f) << 24) | (UInt32(mac[offset + 1]) << 16)
            | (UInt32(mac[offset + 2]) << 8) | UInt32(mac[offset + 3])
        return String(format: "%06u", value % 1_000_000)
    }

    /// A code for a step no earlier code used (the server rejects a reused step), with at least
    /// five seconds left so it is still current when it arrives.
    static func freshTotp(secret: String, after usedStep: UInt64?) async throws -> (code: String, step: UInt64) {
        while true {
            let now = Date.now
            let current = step(at: now)
            let left = 30 - Int(now.timeIntervalSince1970) % 30
            if current > (usedStep ?? 0), left >= 5 {
                return (try totp(secret: secret, step: current), current)
            }
            try await Task.sleep(for: .seconds(left) + .milliseconds(200))
        }
    }

    // MARK: Private

    private static func messageIds(to address: String, subject: String) async throws -> [String] {
        var parts = URLComponents()
        parts.queryItems = [URLQueryItem(name: "query", value: "to:\(address)")]
        let list: MailpitList = try await get("api/v1/search?" + (parts.percentEncodedQuery ?? ""))
        return list.messages.filter { $0.subject == subject }.map(\.id)
    }

    private static func get<T: Decodable>(_ path: String) async throws -> T {
        guard let url = URL(string: mailpit + path) else { throw LiveStackError.badAddress }
        let (data, _) = try await URLSession.shared.data(from: url)
        return try JSONDecoder().decode(T.self, from: data)
    }

    private static func base32Decode(_ text: String) throws -> Data {
        let alphabet = Array("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567")
        var bits = 0
        var buffer: UInt32 = 0
        var bytes = [UInt8]()
        for char in text.uppercased() where char != "=" && char != " " {
            guard let index = alphabet.firstIndex(of: char) else { throw LiveStackError.badSecret }
            buffer = (buffer << 5) | UInt32(index)
            bits += 5
            if bits >= 8 {
                bits -= 8
                bytes.append(UInt8((buffer >> UInt32(bits)) & 0xff))
            }
        }
        return Data(bytes)
    }
}

enum LiveStackError: Error { case noEmail, badAddress, badSecret }

private struct MailpitList: Decodable {
    let messages: [MailpitSummary]
}

private struct MailpitSummary: Decodable {
    let id: String
    let subject: String
    enum CodingKeys: String, CodingKey { case id = "ID", subject = "Subject" }
}

private struct MailpitMessage: Decodable {
    let text: String
    enum CodingKeys: String, CodingKey { case text = "Text" }
}
