import SwiftUI
import UIKit

enum OnboardingOutcome: String, Codable { case completed, skipped }
struct OnboardingStatus: Decodable {
    let eligible: Bool
    let outcome: OnboardingOutcome?
}
struct OnboardingPresentation: Identifiable {
    let id = UUID()
    let automatic: Bool
}
private struct OnboardingPreference: Codable {
    let outcome: OnboardingOutcome
    var pending: Bool
}
extension APIClient {
    func iosOnboardingStatus() async throws -> OnboardingStatus {
        let result: OnboardingStatus = try await get("api/onboarding/ios")
        guard result.outcome == nil || !result.eligible else { throw APIError.invalidResponse }
        return result
    }
    func saveIOSOnboarding(_ outcome: OnboardingOutcome) async throws -> OnboardingStatus {
        let body = try JSONEncoder().encode(["action": outcome.rawValue])
        let data = try await send("api/onboarding/ios", method: "POST", body: body)
        guard let result = try? JSONDecoder().decode(OnboardingStatus.self, from: data),
              result.outcome != nil, !result.eligible else { throw APIError.invalidResponse }
        return result
    }
}

@MainActor
final class OnboardingCoordinator: ObservableObject {
    @Published private(set) var presentation: OnboardingPresentation?
    @Published private(set) var eligible = false
    @Published private(set) var saving = false
    @Published var notice: UserMessage?
    var onUnauthorized: (() -> Void)?
    private let api: APIClient
    private let defaults: UserDefaults
    private var userID: String?
    private var demo = false
    private var context = UUID()
    private var preference: OnboardingPreference?
    private var handled = false
    private var refreshing = false
    private var createRequested = false
    private var key: String? { userID.map { "jobgenie.onboarding.ios.\(api.baseURL.absoluteString).\($0)" } }

    init(api: APIClient, defaults: UserDefaults = .standard) { self.api = api; self.defaults = defaults }
    func start(userID: String?, demo: Bool) {
        guard self.userID != userID || self.demo != demo else { return }
        reset(); self.userID = userID; self.demo = demo
        if !demo, let key, let data = defaults.data(forKey: key) {
            preference = try? JSONDecoder().decode(OnboardingPreference.self, from: data)
            handled = preference != nil
        }
    }
    func reset() {
        context = UUID(); userID = nil; demo = false; preference = nil; handled = false
        presentation = nil; eligible = false; saving = false; refreshing = false; createRequested = false; notice = nil
    }
    private func persist() {
        if let key, let preference, let data = try? JSONEncoder().encode(preference) { defaults.set(data, forKey: key) }
    }
    func forgetAccount(_ owner: String) {
        defaults.removeObject(forKey: "jobgenie.onboarding.ios.\(api.baseURL.absoluteString).\(owner)")
        if userID == owner { reset() }
    }
    private func receive(_ status: OnboardingStatus) {
        if let outcome = status.outcome {
            handled = true; preference = OnboardingPreference(outcome: outcome, pending: false); persist()
        }
        eligible = status.eligible && !handled
        if presentation?.automatic == true && !eligible { presentation = nil }
    }
    private func unauthorized(_ failure: Error) {
        if failure as? APIError == .unauthorized { reset(); onUnauthorized?() }
    }
    func retry() async {
        guard userID != nil, !demo, let preference, preference.pending, !saving else { return }
        let current = context
        saving = true
        defer { if current == context { saving = false } }
        do {
            let result = try await api.saveIOSOnboarding(preference.outcome)
            guard current == context else { return }
            receive(result); notice = nil
        } catch {
            guard current == context else { return }
            unauthorized(error)
            if current == context, !(error is CancellationError) {
                notice = .text("引导选择暂未保存到账号，你可以继续使用并稍后重试。")
            }
        }
    }
    func refresh() async {
        guard userID != nil, !demo, !refreshing else { return }
        let current = context
        refreshing = true
        defer { if current == context { refreshing = false } }
        await retry()
        guard current == context else { return }
        do {
            let result = try await api.iosOnboardingStatus()
            guard current == context else { return }
            receive(result)
        } catch { if current == context { unauthorized(error) } }
    }
    func showAutomatically(safe: Bool) {
        guard userID != nil, !demo, eligible, !handled, presentation == nil, safe else { return }
        presentation = OnboardingPresentation(automatic: true)
    }
    func openManual() {
        guard userID != nil, presentation == nil else { return }
        presentation = OnboardingPresentation(automatic: false)
        Task { await refresh() }
    }
    func finish(_ outcome: OnboardingOutcome, create: Bool = false) {
        guard userID != nil, presentation != nil else { return }
        presentation = nil; createRequested = create
        guard !demo, !handled else { return }
        handled = true; eligible = false
        preference = OnboardingPreference(outcome: outcome, pending: true); persist()
        Task { await retry() }
    }
    func consumeCreateRequest() -> Bool {
        defer { createRequested = false }
        return userID != nil && createRequested
    }
}

private struct OnboardingSurface: ViewModifier {
    @EnvironmentObject private var model: AppModel
    @Environment(\.scenePhase) private var phase
    let blocked: Bool
    @State private var visible = false
    @State private var keyboard = false
    private struct TaskKey: Equatable { let active: Bool; let blocked: Bool }
    private var safe: Bool {
        visible && phase == .active && !blocked && !keyboard && !model.bulkBusy && !model.mailBusy
        && !model.remindersBusy && !model.attachmentBusy && model.historyMutations.isEmpty
        && model.feedback.presentation == nil && model.push.destination == nil && !PresentationSafety.isBlocked()
    }
    func body(content: Content) -> some View {
        content.onAppear { visible = true }.onDisappear { visible = false }
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in keyboard = true }
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in keyboard = false }
            .task(id: TaskKey(active: phase == .active, blocked: blocked)) {
                guard phase == .active, !blocked else { return }
                while !Task.isCancelled {
                    model.onboarding.showAutomatically(safe: safe)
                    do { try await Task.sleep(for: .milliseconds(500)) } catch { return }
                }
            }
    }
}
extension View {
    func onboardingSurface(blocked: Bool = false) -> some View { modifier(OnboardingSurface(blocked: blocked)) }
}
