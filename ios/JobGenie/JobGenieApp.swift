import SwiftUI

@main
struct JobGenieApp: App {
    @UIApplicationDelegateAdaptor(PushAppDelegate.self) private var pushDelegate
    @StateObject private var model = AppModel()
    @StateObject private var language = LanguageSettings()
    @Environment(\.scenePhase) private var scenePhase
    var body: some Scene {
        WindowGroup {
            Group {
                if model.isRestoring { ProgressView("正在恢复会话…") }
                else if model.user == nil { WelcomeView() }
                else { MainTabs().id(model.user?.id) }
            }
            .environmentObject(model)
            .environmentObject(language)
            .environmentObject(model.feedback)
            .environmentObject(model.push)
            .environmentObject(model.onboarding)
            .environment(\.locale, language.locale)
            .tint(Brand.teal)
            .task {
                PushAppDelegate.attach(model.push)
                await model.restore()
            }
            .task(id: "\(model.user?.id ?? "signed-out"):\(model.isDemo):\(language.locale.identifier)") {
                guard !model.isRestoring else { return }
                await model.push.context(userID: model.user?.id, demo: model.isDemo, locale: language.locale.identifier)
            }
            .onChange(of: model.isRestoring) { _, restoring in
                if !restoring { Task { await model.push.context(userID: model.user?.id, demo: model.isDemo, locale: language.locale.identifier) } }
            }
            .onChange(of: scenePhase) { _, phase in
                if phase == .active { language.refreshSystemLanguages(); Task { await model.revalidate(); await model.push.foreground() } }
            }
        }
    }
}
struct MainTabs: View {
    @EnvironmentObject private var model: AppModel
    @EnvironmentObject private var push: PushCoordinator
    @EnvironmentObject private var feedback: FeedbackCoordinator
    @EnvironmentObject private var onboarding: OnboardingCoordinator
    @Environment(\.locale) private var locale
    @Environment(\.scenePhase) private var scenePhase
    @State private var selection = 0
    @State private var creating = false
    var body: some View {
        TabView(selection: $selection) {
            NavigationStack { ApplicationsView() }.tabItem { Label("申请", systemImage: "square.stack.3d.up") }.tag(0)
            NavigationStack { ScheduleView(onOpenApplications: { selection = 0 }) }.tabItem { Label("日程", systemImage: "calendar") }.badge(model.reminderUnreadCount).tag(1)
            NavigationStack { MailView() }.tabItem { Label("邮箱", systemImage: "envelope") }.tag(2)
            NavigationStack { AccountView() }.tabItem { Label("我的", systemImage: "person.crop.circle") }.tag(3)
        }
        .sheet(item: Binding(get: { onboarding.presentation }, set: { if $0 == nil { onboarding.finish(.skipped) } }), onDismiss: {
            if onboarding.consumeCreateRequest() { selection = 0; creating = true }
        }) { presentation in OnboardingView(presentation: presentation) }
        .sheet(isPresented: $creating) { JobEditor(job: nil) }
        .safeAreaInset(edge: .top) {
            if let notice = onboarding.notice {
                HStack {
                    Text(notice.localized(locale: locale)).font(.footnote)
                    Button("重试") { Task { await onboarding.retry() } }.disabled(onboarding.saving)
                    Button("关闭") { onboarding.notice = nil }
                }.padding().background(.regularMaterial).accessibilityIdentifier("onboarding.notice")
            }
        }
        .sheet(item: $feedback.presentation) { _ in FeedbackView() }
        .sheet(item: $push.destination) { destination in
            NavigationStack { JobDetailView(jobID: destination.jobID) }
        }
        .task(id: model.sessionGeneration) {
            feedback.start(userID: model.user?.id, demo: model.isDemo)
            feedback.setForeground(scenePhase == .active)
            onboarding.start(userID: model.user?.id, demo: model.isDemo)
            await onboarding.refresh()
        }
        .onChange(of: scenePhase) { _, phase in
            feedback.setForeground(phase == .active)
            if phase == .active { Task { await onboarding.refresh() } }
        }
        .task(id: scenePhase) {
            guard scenePhase == .active else { return }
            while !Task.isCancelled {
                await model.refreshReminders()
                do { try await Task.sleep(for: .seconds(30)) } catch { return }
            }
        }
    }
}
