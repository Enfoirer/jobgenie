import SwiftUI

struct ApplicationsView: View {
    @EnvironmentObject private var model: AppModel
    @State private var search = ""
    @State private var filter: ApplicationStatus?
    @State private var tagFilter: String?
    @State private var creating = false
    @State private var selecting = false
    @State private var selected: Set<String> = []
    @State private var archived = false
    @State private var pinError: UserMessage?
    private var visibleJobs: [Job] { model.jobs.filter { ($0.archivedAt != nil) == archived } }
    private var filtered: [Job] {
        visibleJobs.filter { job in
            (filter == nil || job.status == filter) && ApplicationTags.matches(job, selected: tagFilter) && (search.isEmpty || "\(job.company) \(job.position) \(job.location ?? "")".localizedCaseInsensitiveContains(search))
        }.pinnedFirst
    }
    var body: some View {
        List {
                DemoNotice()
            Section { NavigationLink { SharedJobsView() } label: { Label("分享的岗位", systemImage: "square.and.arrow.down") }.accessibilityIdentifier("jobs.shared") }
            Section {
                VStack(alignment: .leading, spacing: 12) {
                    Text("每一步，都算数。").font(.title2.bold())
                    Text("记录进展，把精力留给下一个机会。") .font(.subheadline).foregroundStyle(.secondary)
                    HStack(spacing: 20) {
                        metric("全部申请", count: visibleJobs.count)
                        metric("面试中", count: visibleJobs.filter { $0.status == .interviewing }.count)
                        metric("Offer", count: visibleJobs.filter { $0.status == .offer }.count)
                    }.padding(.top, 6)
                }.padding(.vertical, 8)
            }
            Section {
                Toggle("查看已归档申请", isOn: $archived).disabled(model.bulkBusy)
                    .accessibilityIdentifier("jobs.archived")
                Toggle("批量选择", isOn: $selecting).disabled(model.bulkBusy)
                    .accessibilityIdentifier("jobs.bulkMode")
                Picker("状态", selection: $filter) {
                    Text("全部状态").tag(ApplicationStatus?.none)
                    ForEach(ApplicationStatus.allCases) { status in Text(LocalizedStringKey(status.title)).tag(Optional(status)) }
                }.accessibilityIdentifier("jobs.filter").disabled(model.bulkBusy)
                Picker("标签", selection: $tagFilter) {
                    Text("全部标签").tag(String?.none)
                    ForEach(ApplicationTags.choices(model.jobs, keeping: tagFilter), id: \.self) { tag in Text(verbatim: tag).tag(Optional(tag)) }
                }.accessibilityIdentifier("jobs.tagFilter").disabled(model.bulkBusy)
            }
            if selecting {
                Section { BulkControls(selected: $selected, records: filtered.map { ($0.id, "\($0.company) · \($0.position)") }, archived: archived) }
            }
            if let error = model.jobsError { Section { ErrorBanner(message: error) { Task { await model.refreshJobs() } } } }
            if let pinError { Section { ErrorBanner(message: pinError) { self.pinError = nil } } }
            Section("申请记录 · \(filtered.count)") {
                if model.jobs.isEmpty && (model.jobsLoading || !model.jobsLoaded) && model.jobsError == nil { ProgressView("正在加载申请…") }
                else if filtered.isEmpty && model.jobsError == nil {
                    if model.jobs.isEmpty {
                        ContentUnavailableView {
                            Label("还没有申请记录", systemImage: "tray")
                        } description: {
                            Text("添加公司和职位后，即可记录状态、安排面试并关联投递材料。")
                        } actions: {
                            Button { creating = true } label: { Text("创建第一份申请").frame(minHeight: 44) }.buttonStyle(.borderedProminent).accessibilityIdentifier("jobs.empty.create")
                        }
                    } else if !search.isEmpty || filter != nil || tagFilter != nil {
                        ContentUnavailableView {
                            Label("没有匹配的申请", systemImage: "magnifyingglass")
                        } description: { Text("调整搜索或状态筛选以查看已有申请。") } actions: {
                            Button { search = ""; filter = nil; tagFilter = nil; selected = [] } label: { Text("清除筛选条件").frame(minHeight: 44) }.accessibilityIdentifier("jobs.empty.clearFilters")
                        }
                    } else {
                        ContentUnavailableView {
                            Label(LocalizedStringKey(archived ? "暂无已归档申请" : "申请均已归档"), systemImage: "archivebox")
                        } description: { Text("切换申请视图，查看并恢复需要继续跟进的申请。") } actions: {
                            Button { archived.toggle(); selected = [] } label: { Text(LocalizedStringKey(archived ? "查看活跃申请" : "查看已归档申请")).frame(minHeight: 44) }.accessibilityIdentifier("jobs.empty.switchArchive")
                        }
                    }
                } else {
                    ForEach(filtered) { job in
                        HStack {
                        if selecting { BulkSelectionToggle(selected: $selected, id: job.id, label: job.company).disabled(model.bulkBusy) }
                        NavigationLink { JobDetailView(jobID: job.id) } label: {
                            HStack(alignment: .top, spacing: 12) {
                                CompanyMark(company: job.company)
                                VStack(alignment: .leading, spacing: 7) {
                                    Text(job.company).font(.headline)
                                    if job.isPinned { Label("已置顶", systemImage: "pin.fill").font(.caption).foregroundStyle(Brand.teal) }
                                    if !job.labels.isEmpty { Text(verbatim: job.labels.joined(separator: ", ")).font(.caption).foregroundStyle(Brand.teal).fixedSize(horizontal: false, vertical: true) }
                                    Text(job.position).font(.subheadline)
                                    if let location = job.location, !location.isEmpty { Text(location).font(.caption).foregroundStyle(.secondary) }
                                    StatusBadge(status: job.status)
                                }
                            }.padding(.vertical, 6)
                        }.accessibilityIdentifier("job.\(job.id)").disabled(model.bulkBusy)
                        Button {
                            Task {
                                do { try await model.setPinned(!job.isPinned, jobID: job.id); pinError = nil }
                                catch is CancellationError { }
                                catch { pinError = model.message(error) }
                            }
                        } label: {
                            Image(systemName: job.isPinned ? "pin.slash" : "pin")
                                .frame(minWidth: 44, minHeight: 44)
                        }.buttonStyle(.borderless).accessibilityLabel(LocalizedStringKey(job.isPinned ? "取消置顶" : "置顶申请"))
                            .accessibilityIdentifier("job.pin.\(job.id)")
                            .disabled(model.pinBusy || model.bulkBusy || selecting)
                        }
                    }
                }
            }
        }
        .localizedNavigationTitle("我的申请")
        .searchable(text: $search, prompt: "搜索公司、职位或地点")
        .toolbar { Button { creating = true } label: { Image(systemName: "plus") }.accessibilityLabel("添加申请").accessibilityIdentifier("jobs.add").disabled(model.bulkBusy) }
        .onChange(of: archived) { _, _ in selected = []; model.feedback.interacted() }
        .onChange(of: filter) { _, _ in selected = []; model.feedback.interacted() }
        .onChange(of: tagFilter) { _, _ in selected = []; model.feedback.interacted() }
        .onChange(of: model.user?.id) { _, _ in tagFilter = nil; selected = [] }
        .onChange(of: search) { _, _ in selected = []; model.feedback.interacted() }
        .onChange(of: selecting) { _, value in if !value { selected = [] } }
        .sheet(isPresented: $creating) { JobEditor(job: nil) }
        .refreshable { await model.refreshJobs() }
        .task { await model.refreshJobs() }
        .feedbackSurface(blocked: creating || selecting || !search.isEmpty || tagFilter != nil || model.jobsLoading || model.pinBusy)
        .onboardingSurface(blocked: creating || selecting || !search.isEmpty || tagFilter != nil || model.jobsLoading || model.pinBusy || !model.jobsLoaded || model.jobsError != nil)
    }
    private func metric(_ title: LocalizedStringKey, count: Int) -> some View {
        VStack(alignment: .leading, spacing: 4) { Text(count, format: .number).font(.title.bold()).foregroundStyle(Brand.teal); Text(title).font(.caption).foregroundStyle(.secondary) }
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}
struct JobDetailView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.scenePhase) private var scenePhase
    let jobID: String
    @State private var editing = false
    @State private var historyEditor: HistoryEditorTarget?
    @State private var scheduleEditor: ScheduleEditorTarget?
    @State private var deleting: HistoryEntry?
    @State private var confirmingDelete = false
    @State private var loading = false
    @State private var error: UserMessage?
    private var job: Job? { model.jobs.first { $0.id == jobID } }
    private var history: [HistoryEntry] { model.histories[jobID] ?? [] }
    private var mutating: Bool { model.historyMutations.contains(jobID) || model.pinBusy }
    var body: some View {
        Group {
            if let job {
                List {
                DemoNotice()
                    Section {
                        HStack(spacing: 14) { CompanyMark(company: job.company); VStack(alignment: .leading, spacing: 6) { Text(job.company).font(.title2.bold()); Text(job.position).foregroundStyle(.secondary) } }
                        StatusBadge(status: job.status).accessibilityIdentifier("job.currentStatus")
                        if let location = job.location, !location.isEmpty { Label(location, systemImage: "mappin.and.ellipse") }
                        LabeledContent("申请日期") { Text(job.dateApplied, format: .dateTime.year().month(.abbreviated).day()).accessibilityIdentifier("job.appliedDate") }
                        if let raw = job.jobUrl, let url = JobDraft.safeURL(raw) { Link(destination: url) { Label("查看岗位链接", systemImage: "arrow.up.right.square") } }
                    }
                    Section("标签") {
                        if job.labels.isEmpty { Text("暂无标签").foregroundStyle(.secondary) }
                        ForEach(job.labels, id: \.self) { tag in Text(verbatim: tag) }
                    }
                    Section { NavigationLink { FollowUpTasksView(jobID: jobID) } label: { Label("跟进任务", systemImage: "checklist") }.accessibilityIdentifier("job.tasks") }
                    Section { NavigationLink { JobDocumentsView(jobID: jobID) } label: { Label("申请材料与版本", systemImage: "doc.on.doc") }.accessibilityIdentifier("job.documents") }
                    Section("备注") {
                        if let notes = job.notes, !notes.isEmpty { Text(verbatim: notes).textSelection(.enabled) }
                        else { Text("暂无备注") }
                    }
                    Section("状态时间线") {
                        Button { historyEditor = HistoryEditorTarget(entry: nil) } label: {
                            Label("更新状态 / 新增历史", systemImage: "plus.circle")
                        }.accessibilityIdentifier("history.add").disabled(mutating || loading)
                        Text("当前状态由有效历史中最新的记录决定。修改较早记录不一定改变当前状态。")
                            .font(.footnote).foregroundStyle(.secondary)
                        if loading { ProgressView() }
                        if mutating { ProgressView("正在保存状态…") }
                        if let error { ErrorBanner(message: error) { Task { await load() } } }
                        ForEach(history) { entry in
                            VStack(alignment: .leading, spacing: 8) {
                                StatusBadge(status: entry.status)
                                Text(entry.date, format: .dateTime.year().month(.abbreviated).day().hour().minute()).font(.caption).foregroundStyle(.secondary)
                                if let stage = entry.interviewStage, !stage.isEmpty { Text(verbatim: stage) }
                                if let notes = entry.notes, !notes.isEmpty { Text(verbatim: notes).font(.subheadline) }
                                if !entry.affectsCurrentStatus { Text("仅保留历史，不影响当前状态").font(.caption).foregroundStyle(.secondary) }
                                if let source = entry.source {
                                    Label("邮件来源", systemImage: "envelope").font(.caption.bold())
                                    if let subject = source.subject, !subject.isEmpty { Text(verbatim: subject).font(.caption) }
                                    if let from = source.from, !from.isEmpty { Text(verbatim: from).font(.caption).foregroundStyle(.secondary) }
                                }
                                if let time = entry.scheduledTime { LabeledContent("预约时间") { Text(time, format: .dateTime.year().month().day().hour().minute()) }.font(.caption) }
                                if let time = entry.deadline { LabeledContent("截止时间") { Text(time, format: .dateTime.year().month().day().hour().minute()) }.font(.caption) }
                                ForEach(ScheduleKind.allCases) { kind in
                                    Button(LocalizedStringKey(kind.editTitle)) {
                                        scheduleEditor = ScheduleEditorTarget(jobID: jobID, entryID: entry.id, kind: kind,
                                            time: kind == .appointment ? entry.scheduledTime : entry.deadline)
                                    }.buttonStyle(.borderless).disabled(mutating || loading)
                                        .accessibilityIdentifier("history.schedule.\(kind.rawValue).\(entry.id)")
                                }
                                HStack {
                                    Button("编辑记录") { historyEditor = HistoryEditorTarget(entry: entry) }
                                        .accessibilityIdentifier("history.edit.\(entry.id)")
                                    Spacer()
                                    Button("删除记录", role: .destructive) { deleting = entry; confirmingDelete = true }
                                        .accessibilityIdentifier("history.delete.\(entry.id)")
                                }.buttonStyle(.borderless).disabled(mutating || loading)
                            }.padding(.vertical, 4)
                        }
                        if !loading && history.isEmpty && error == nil { Text("暂无状态记录").foregroundStyle(.secondary) }
                    }
                }
                .toolbar { Button("编辑") { editing = true }.accessibilityIdentifier("job.edit") }
                .sheet(isPresented: $editing) { JobEditor(job: job) }
                .sheet(item: $historyEditor, onDismiss: { Task { await load() } }) { target in
                    HistoryEditor(jobID: jobID, entry: target.entry, status: job.status)
                }
                .sheet(item: $scheduleEditor) { ScheduleEditor(target: $0) }
                .alert("删除这条状态记录？", isPresented: $confirmingDelete) {
                    Button("取消", role: .cancel) { deleting = nil }
                    Button("确认删除", role: .destructive) { Task { await removeHistory() } }
                } message: {
                    Text("删除后会重新计算当前状态，并移除该记录关联的日程和提醒。此操作无法在 App 内撤销。")
                }
                .refreshable { await load() }
            } else if loading { ProgressView("正在加载申请…") }
            else if let error { ErrorBanner(message: error) { Task { await load() } } }
            else { ContentUnavailableView("申请已不可用", systemImage: "tray") }
        }.localizedNavigationTitle("申请详情").navigationBarTitleDisplayMode(.inline).task { await load() }
            .onChange(of: scenePhase) { _, phase in if phase == .active { Task { await load() } } }
    }
    private func load() async {
        guard !loading, !mutating else { return }
        loading = true; error = nil
        defer { loading = false }
        do { try await model.refreshDetail(jobID: jobID) }
        catch is CancellationError { }
        catch { self.error = model.message(error) }
    }
    private func removeHistory() async {
        guard let entry = deleting else { return }
        deleting = nil; error = nil
        do { try await model.deleteHistory(jobID: jobID, entryID: entry.id) }
        catch is CancellationError { }
        catch { self.error = model.message(error) }
    }
}
struct JobEditor: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    let job: Job?
    private var onSaved: (() -> Void)? = nil
    private var fromShare = false
    @State private var draft: JobDraft
    @State private var tagInput = ""
    @State private var saving = false
    @State private var error: UserMessage?
    init(job: Job?) { self.job = job; _draft = State(initialValue: JobDraft(job: job)) }
    init(shared: SharedJobDraft, onSaved: @escaping () -> Void) {
        job = nil; self.onSaved = onSaved; fromShare = true
        var draft = JobDraft(); draft.jobUrl = shared.url; draft.company = shared.company; draft.position = shared.position
        draft.notes = shared.title
        _draft = State(initialValue: draft)
    }
    var body: some View {
        NavigationStack {
            Form {
                if fromShare, let user = model.user { Section("保存到当前账号") { Text(verbatim: user.email) } }
                Section("必填信息") {
                    TextField("公司", text: $draft.company).accessibilityIdentifier("editor.company")
                    TextField("职位", text: $draft.position).accessibilityIdentifier("editor.position")
                }
                Section("更多信息") {
                    TextField("地点", text: $draft.location).accessibilityIdentifier("editor.location")
                    TextField("岗位链接 · https://", text: $draft.jobUrl).accessibilityIdentifier("editor.url").keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                    TextField("备注", text: $draft.notes, axis: .vertical).lineLimit(4...10).accessibilityIdentifier("editor.notes")
                }
                Section("标签") {
                    ApplicationTagEditor(tags: $draft.tags, input: $tagInput)
                }
                if let error { Section { ErrorBanner(message: error) } }
                Section { Text(LocalizedStringKey(job == nil ? "新申请的初始状态为“已申请”。" : "此处编辑申请信息；状态沿用已有时间线。")) .font(.footnote).foregroundStyle(.secondary) }
            }.disabled(saving)
            .localizedNavigationTitle(job == nil ? "添加申请" : "编辑申请").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() }.disabled(saving) }
                ToolbarItem(placement: .confirmationAction) { Button(LocalizedStringKey(saving ? "保存中…" : "保存")) { Task { await save() } }.disabled(saving).accessibilityIdentifier("editor.save") }
            }.interactiveDismissDisabled(saving)
        }
    }
    private func save() async {
        do { draft.tags = try ApplicationTags.appending(tagInput, to: draft.tags); tagInput = "" }
        catch { self.error = .text(ApplicationTags.limitMessage); return }
        if let message = draft.validationMessage { error = .text(message); return }
        saving = true; error = nil
        defer { saving = false }
        do {
            let generation = model.sessionGeneration
            try await model.save(draft, id: job?.id)
            guard generation == model.sessionGeneration else { return }
            onSaved?(); dismiss()
        } catch { self.error = model.message(error) }
    }
}

private struct ApplicationTagEditor: View {
    @Binding var tags: [String]
    @Binding var input: String
    @State private var error = false
    var body: some View {
        HStack {
            TextField("新标签", text: $input).accessibilityIdentifier("editor.tagInput")
                .textInputAutocapitalization(.never).autocorrectionDisabled().submitLabel(.done).onSubmit(add)
            Button("添加标签", action: add).accessibilityIdentifier("editor.addTag").buttonStyle(.borderless)
        }
        Text("最多 10 个标签，每个不超过 30 个字符。").font(.footnote).foregroundStyle(.secondary)
        ForEach(tags, id: \.self) { tag in
            HStack {
                Text(verbatim: tag)
                Spacer()
                Button { tags.removeAll { $0 == tag } } label: { Image(systemName: "xmark.circle").frame(minWidth: 44, minHeight: 44) }
                    .buttonStyle(.borderless).accessibilityLabel(Text("删除标签 \(tag)")).accessibilityIdentifier("editor.removeTag.\(tag)")
            }
        }
        if error { Text(LocalizedStringKey(ApplicationTags.limitMessage)).foregroundStyle(.red) }
    }
    private func add() {
        do { tags = try ApplicationTags.appending(input, to: tags); input = ""; error = false }
        catch { self.error = true }
    }
}
