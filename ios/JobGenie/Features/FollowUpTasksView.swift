import SwiftUI

struct FollowUpEditorTarget: Identifiable { let id = UUID(); let task: FollowUpTask?; let jobID: String? }
struct FollowUpTasksView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.scenePhase) private var phase
    var jobID: String? = nil
    @State private var filter: TaskFilter = .open
    @State private var editor: FollowUpEditorTarget?
    @State private var deleting: FollowUpTask?
    @State private var error: UserMessage?
    var body: some View {
        TimelineView(.periodic(from: .now, by: 30)) { context in
            List {
                DemoNotice()
                Section {
                    Text("联系 HR、完成测评或准备面试。完成任务不会改变申请状态。")
                    Picker("任务分类", selection: $filter) { ForEach(TaskFilter.allCases) { Text(LocalizedStringKey($0.title)).tag($0) } }.accessibilityIdentifier("tasks.filter")
                }
                if let error { ErrorBanner(message: error) }
                if let failure = model.tasksError { ErrorBanner(message: failure) { Task { await model.refreshTasks() } } }
                if model.tasksLoading { ProgressView("正在加载任务…") }
                let tasks = model.followUpTasks.filter { (jobID == nil || $0.jobId == jobID) && filter.includes($0, now: context.date) }
                if model.tasksLoaded && !model.tasksLoading && model.tasksError == nil && tasks.isEmpty { Text("暂无此类任务，可添加任务或切换分类。").accessibilityIdentifier("tasks.empty") }
                ForEach(tasks) { task in
                    Section {
                        Text(verbatim: task.title).font(.headline).accessibilityIdentifier("task.title.\(task.id)")
                        NavigationLink { JobDetailView(jobID: task.jobId) } label: { Text(verbatim: "\(task.company) · \(task.position)") }
                        if task.archived { Text("申请已归档，任务提醒暂停。") }
                        if let at = task.dueAt { LabeledContent("截止时间") { Text(at, format: .dateTime.year().month().day().hour().minute()) } }
                        else { Text("待补截止时间") }
                        if let at = task.completedAt { LabeledContent("完成时间") { Text(at, format: .dateTime.year().month().day().hour().minute()) } }
                        if !task.notes.isEmpty { Text(verbatim: task.notes) }
                        Button(LocalizedStringKey(task.completedAt == nil ? "完成任务" : "重新打开任务")) { Task { await act(task) } }.accessibilityIdentifier("task.complete.\(task.id)")
                        Button("编辑任务") { editor = FollowUpEditorTarget(task: task, jobID: jobID) }.accessibilityIdentifier("task.edit.\(task.id)")
                        Button("删除任务", role: .destructive) { deleting = task }.accessibilityIdentifier("task.delete.\(task.id)")
                    }.disabled(model.tasksBusy)
                }
            }
        }.localizedNavigationTitle("跟进任务")
        .toolbar { Button { editor = FollowUpEditorTarget(task: nil, jobID: jobID) } label: { Label("添加任务", systemImage: "plus") }.disabled(model.tasksBusy).accessibilityIdentifier("tasks.add") }
        .sheet(item: $editor) { FollowUpTaskEditor(target: $0) }
        .confirmationDialog("删除任务并停止提醒？", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), titleVisibility: .visible) {
            if let task = deleting { Button("确认删除任务", role: .destructive) { Task { await act(task, remove: true) }; deleting = nil } }
        }
        .task { await model.refreshTasks() }
        .refreshable { await model.refreshTasks() }
        .task(id: phase) { guard phase == .active else { return }; while !Task.isCancelled { await model.refreshTasks(); do { try await Task.sleep(for: .seconds(30)) } catch { return } } }
    }
    private func act(_ task: FollowUpTask, remove: Bool = false) async {
        error = nil; do { try await model.changeTask(task, remove: remove) } catch is CancellationError { } catch { self.error = model.message(error) }
    }
}

struct FollowUpTaskEditor: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    let target: FollowUpEditorTarget
    @State private var draft: FollowUpDraft
    @State private var hasTime: Bool
    @State private var time: Date
    @State private var requestID = UUID().uuidString
    @State private var saving = false
    @State private var error: UserMessage?
    init(target: FollowUpEditorTarget) {
        self.target = target; _draft = State(initialValue: FollowUpDraft(jobID: target.jobID ?? "", task: target.task))
        _hasTime = State(initialValue: target.task?.dueAt != nil); _time = State(initialValue: target.task?.dueAt ?? .now.addingTimeInterval(86400))
    }
    var body: some View {
        NavigationStack {
            Form {
                if target.task == nil && target.jobID == nil {
                    Picker("关联申请", selection: $draft.jobID) {
                        Text("请选择申请").tag("")
                        ForEach(model.jobs) { Text(verbatim: "\($0.company) · \($0.position)").tag($0.id) }
                    }.accessibilityIdentifier("taskEditor.job")
                    if let failure = model.jobsError { ErrorBanner(message: failure) { Task { await model.refreshJobs() } } }
                }
                TextField("任务标题", text: $draft.title).accessibilityIdentifier("taskEditor.title")
                TextField("任务备注", text: $draft.notes, axis: .vertical).accessibilityIdentifier("taskEditor.notes")
                Toggle("设置截止时间", isOn: $hasTime).accessibilityIdentifier("taskEditor.hasTime")
                if hasTime { DatePicker("截止时间", selection: $time, in: FollowUpDraft.dateRange).accessibilityIdentifier("taskEditor.time") }
                Toggle("截止前提醒", isOn: $draft.reminderEnabled).accessibilityIdentifier("taskEditor.reminder")
                Text("使用提醒设置中的提前时间。未设置或已过截止时间不会提醒；完成、删除或归档申请后停止提醒。改期或重新打开会生成新提醒。")
                    .font(.footnote).foregroundStyle(.secondary)
                if let error { ErrorBanner(message: error) }
            }.disabled(saving)
            .localizedNavigationTitle(target.task == nil ? "添加任务" : "编辑任务")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() }.disabled(saving) }
                ToolbarItem(placement: .confirmationAction) { Button("保存任务") { Task { await save() } }.disabled(saving || draft.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || draft.jobID.isEmpty).accessibilityIdentifier("taskEditor.save") }
            }.interactiveDismissDisabled(saving)
            .task { if target.task == nil && target.jobID == nil { await model.refreshJobs() } }
        }
    }
    private func save() async {
        draft.dueAt = hasTime ? time : nil; saving = true; error = nil; defer { saving = false }
        do { try await model.saveTask(draft, existing: target.task, requestID: requestID); dismiss() }
        catch is CancellationError { }
        catch { self.error = model.message(error) }
    }
}
