import SwiftUI

struct OnboardingView: View {
    @EnvironmentObject private var onboarding: OnboardingCoordinator
    let presentation: OnboardingPresentation
    @State private var step = 0
    @AccessibilityFocusState private var headingFocused: Bool
    private let steps = [
        ("管理你的求职申请", "添加公司和职位，并随进展更新申请状态。", "在申请详情中查看和编辑状态历史。", "square.stack.3d.up"),
        ("掌握面试与笔试时间", "在申请中补充面试时间和笔试截止时间，统一显示在日程中。", "在提醒页调整提前时间，并在 App 内查看提醒。", "calendar"),
        ("保存投递时使用的材料", "为每份申请关联简历、求职信和作品集。", "在申请详情中查看已保存的材料及历史版本。", "doc.on.doc"),
    ]
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    Text("第 \(step + 1) 步，共 3 步").font(.subheadline).foregroundStyle(.secondary)
                        .accessibilityIdentifier("onboarding.step")
                    Image(systemName: steps[step].3).font(.system(size: 48)).foregroundStyle(Brand.teal).accessibilityHidden(true)
                    Text(LocalizedStringKey(steps[step].0)).font(.largeTitle.bold()).accessibilityAddTraits(.isHeader)
                        .accessibilityFocused($headingFocused).accessibilityIdentifier("onboarding.heading")
                    Text(LocalizedStringKey(steps[step].1)).font(.title3)
                    Text(LocalizedStringKey(steps[step].2)).foregroundStyle(.secondary)
                }.frame(maxWidth: .infinity, alignment: .leading).padding(24)
            }
            .safeAreaInset(edge: .bottom) {
                VStack(spacing: 12) {
                    if step < 2 {
                        Button { step += 1 } label: { Text("下一步").frame(maxWidth: .infinity, minHeight: 44) }
                            .accessibilityIdentifier("onboarding.next").buttonStyle(.borderedProminent)
                    } else {
                        Button {
                            onboarding.finish(.completed, create: true)
                        } label: { Text(LocalizedStringKey(presentation.automatic ? "开始创建申请" : "添加申请")).frame(maxWidth: .infinity, minHeight: 44) }
                            .accessibilityIdentifier("onboarding.create").buttonStyle(.borderedProminent)
                    }
                    HStack {
                        Button { onboarding.finish(.skipped) } label: { Text(LocalizedStringKey(presentation.automatic ? "跳过引导" : "关闭")).frame(minHeight: 44) }
                            .accessibilityIdentifier("onboarding.skip")
                        Spacer()
                        if step > 0 { Button { step -= 1 } label: { Text("上一步").frame(minHeight: 44) }.accessibilityIdentifier("onboarding.back") }
                    }
                }.padding(.horizontal, 24).padding(.vertical, 12).background(.regularMaterial)
            }
            .localizedNavigationTitle(presentation.automatic ? "欢迎使用 JobGenie" : "使用引导")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .topBarTrailing) {
                Button { onboarding.finish(.skipped) } label: { Image(systemName: "xmark").frame(minWidth: 44, minHeight: 44) }
                    .accessibilityLabel("关闭引导").accessibilityIdentifier("onboarding.close")
            } }
            .onAppear { headingFocused = true }
            .onChange(of: step) { _, _ in headingFocused = true }
        }.presentationDetents([.large]).presentationDragIndicator(.visible)
    }
}
