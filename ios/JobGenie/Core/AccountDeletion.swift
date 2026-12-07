import Foundation

struct AccountDeletionBody: Encodable {
    let password: String
    let confirmation: String
    var isValid: Bool { confirmation == "DELETE" && !password.isEmpty && password.utf8.count <= 72 }
}
extension AppModel {
    func deleteAccount(password: String, confirmation: String) async throws {
        let body = AccountDeletionBody(password: password, confirmation: confirmation)
        guard let owner = user?.id, !isDemo, body.isValid else { throw APIError.invalidInput }
        guard !accountDeletionBusy else { throw APIError.conflict }
        let current = sessionGeneration
        accountDeletionBusy = true
        defer { accountDeletionBusy = false }
        do {
            let bytes = try await api.send("api/account", method: "DELETE", body: JSONEncoder().encode(body))
            guard current == sessionGeneration, user?.id == owner else { throw CancellationError() }
            struct Result: Decodable { let deleted: Bool }
            guard let result = try? JSONDecoder().decode(Result.self, from: bytes), result.deleted else { throw APIError.invalidResponse }
            feedback.forgetAccount(owner)
            onboarding.forgetAccount(owner)
            await signOut()
            authMessage = .text("账号及关联数据已永久删除。")
        } catch {
            guard current == sessionGeneration else { throw CancellationError() }
            if error as? APIError == .unauthorized { await signOut(); authMessage = APIError.unauthorized.userMessage }
            throw error
        }
    }
}
