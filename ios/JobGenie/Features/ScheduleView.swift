import SwiftUI

struct ScheduleView: View {
    var onOpenApplications: () -> Void = {}
    @EnvironmentObject private var model: AppModel
    @Environment(\.scenePhase) private var scenePhase
    @State private var editor: ScheduleEditorTarget?
    @State private var taskEditor: FollowUpEditorTarget?
    @State private var bucket: ScheduleBucket = .upcoming
    var body: some View {
        TimelineView(.periodic(from: .now, by: 60)) { context in
            let filtered = model.events.filter { $0.bucket(at: context.date) == bucket }
            List {
                DemoNotice()
                Section {
                    Text("为下一步留出时间").font(.title2.bold()).padding(.vertical, 6)
                    Picker("日程分类", selection: $bucket) { ForEach(ScheduleBucket.allCases) { Text(LocalizedStringKey($0.title)).tag($0) } }
                        .pickerStyle(.menu).accessibilityIdentifier("schedule.filter")
                    Text("时间按 iPhone 当前时区显示。已过时间不代表任务已完成。") .font(.footnote).foregroundStyle(.secondary)
                }
                Section { NavigationLink { FollowUpTasksView() } label: { Label("跟进任务", systemImage: "checklist") }.accessibilityIdentifier("tasks.open") }
                if let error = model.scheduleError { Section { ErrorBanner(message: error) { Task { await model.refreshSchedule(); await model.refreshTasks() } } } }
                Section(LocalizedStringKey(bucket.title)) {
                    if model.events.isEmpty && (model.scheduleLoading || !model.scheduleLoaded) && model.scheduleError == nil { ProgressView("正在加载日程…") }
                    else if model.events.isEmpty && model.scheduleError == nil {
                        ContentUnavailableView {
                            Label("添加面试或笔试时间", systemImage: "calendar.badge.plus")
                        } description: {
                            Text("在申请详情中补充面试时间或笔试截止时间，它们会显示在日程中。")
                        } actions: {
                            Button { onOpenApplications() } label: { Text("前往申请").frame(minHeight: 44) }.buttonStyle(.borderedProminent).accessibilityIdentifier("schedule.empty.applications")
                        }
                    } else if filtered.isEmpty && model.scheduleError == nil {
                        ContentUnavailableView("暂无此类日程", systemImage: "calendar.badge.checkmark", description: Text("切换分类可查看即将到来、已过时间或时间待补充的日程。"))
                    }
                    ForEach(filtered) { event in
                        VStack(alignment: .leading, spacing: 10) {
                            NavigationLink { JobDetailView(jobID: event.jobId) } label: {
                                Label("查看申请详情", systemImage: "arrow.up.right")
                            }.accessibilityIdentifier("schedule.detail.\(event.id)")
                            Label(LocalizedStringKey(event.title), systemImage: event.kind == "deadline" ? "hourglass" : "video").font(.caption.bold()).foregroundStyle(Brand.teal)
                            if event.kind == "task" { Text(verbatim: event.label).font(.headline)
                                Button("编辑任务") { if let task = model.followUpTasks.first(where: { $0.id == event.taskId }) { taskEditor = FollowUpEditorTarget(task: task, jobID: task.jobId) } }.disabled(model.tasksBusy || !model.followUpTasks.contains(where: { $0.id == event.taskId }))
                            }
                            Text(event.company).font(.headline)
                            Text(event.position).font(.subheadline).foregroundStyle(.secondary)
                            if let time = event.time { Text(time, format: .dateTime.year().month(.abbreviated).day().hour().minute()).font(.subheadline.weight(.medium)) }
                            else { Text("尚未安排时间").font(.subheadline).foregroundStyle(.orange) }
                            if let entryID = event.historyId, let kind = ScheduleKind(rawValue: event.kind) {
                                Button(LocalizedStringKey(kind.editTitle)) {
                                    editor = ScheduleEditorTarget(jobID: event.jobId, entryID: entryID, kind: kind, time: event.time)
                                }.buttonStyle(.borderless).disabled(model.historyMutations.contains(event.jobId))
                                    .accessibilityIdentifier("schedule.edit.\(event.id)")
                            }
                        }.padding(.vertical, 6)
                    }
                }
            }
        }.localizedNavigationTitle("日程与待办")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                NavigationLink { RemindersView() } label: { Label("提醒", systemImage: "bell") }
                    .accessibilityIdentifier("reminders.open")
            }
        }
        .sheet(item: $taskEditor) { FollowUpTaskEditor(target: $0) }
        .sheet(item: $editor) { ScheduleEditor(target: $0) }
        .onChange(of: scenePhase) { _, phase in if phase == .active { Task { await model.refreshSchedule(); await model.refreshTasks() } } }
        .refreshable { await model.refreshSchedule(); await model.refreshTasks() }.task { await model.refreshSchedule(); await model.refreshTasks() }
        .feedbackSurface(blocked: editor != nil || taskEditor != nil || model.scheduleLoading)
        .onChange(of: bucket) { _, _ in model.feedback.interacted() }
    }
}
