import SwiftUI
import UniformTypeIdentifiers

struct CSVExportDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.commaSeparatedText] }
    let data: Data
    init(data: Data) { self.data = data }
    init(configuration: ReadConfiguration) throws { data = configuration.file.regularFileContents ?? Data() }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper { FileWrapper(regularFileWithContents: data) }
}

struct DataExportView: View {
    @EnvironmentObject private var model: AppModel
    @State private var jobID = ""
    @State private var timeZone = TimeZone.current.identifier
    @State private var busy: DataExportKind?
    @State private var document: CSVExportDocument?
    @State private var filename = ""
    @State private var exporting = false
    @State private var visible = false
    @State private var operation = UUID()
    @State private var work: Task<Void, Never>?
    @State private var error: UserMessage?
    @State private var saved = false
    var body: some View {
        List {
            DemoNotice()
            Section {
                Text("分别导出申请、状态历史和跟进任务，包含归档申请与已完成任务，不包含已删除记录。")
                if model.isDemo { Text("请登录真实账号后导出数据。演示模式不会访问账号数据。") }
                Picker("导出范围", selection: $jobID) {
                    Text("全部申请（含归档）").tag("")
                    ForEach(model.jobs) { job in Text(verbatim: "\(job.company) · \(job.position)").tag(job.id) }
                }.accessibilityIdentifier("export.scope")
                Picker("导出时区", selection: $timeZone) {
                    ForEach(Array(Set([TimeZone.current.identifier, "UTC"])).sorted(), id: \.self) { zone in Text(verbatim: zone).tag(zone) }
                }.accessibilityIdentifier("export.zone")
                Text("日期同时保留 UTC 和所选时区及其偏移，表头为英文。UTF-8 BOM 用于保留中文。")
            }.disabled(busy != nil || model.isDemo)
            if let failure = model.jobsError { ErrorBanner(message: failure) { Task { await model.refreshJobs() } } }
            Section {
                ForEach(DataExportKind.allCases) { kind in
                    Button { start(kind) } label: {
                        Label(LocalizedStringKey(kind.title), systemImage: "square.and.arrow.up").frame(minHeight: 44)
                    }.disabled(busy != nil || model.isDemo).accessibilityIdentifier("export.\(kind.rawValue)")
                }
                if busy != nil { ProgressView("正在准备 CSV…") }
                if let error { ErrorBanner(message: error) }
                if saved { Text("CSV 已保存，文件副本由你管理。") }
            }
            Section {
                Text("每个文件最多 5,000 行、4 MB。超过限制时不会截断数据，请选择单个申请后重试。")
                Text("疑似公式的字段和 ID 会在 CSV 单元格内添加制表符，按文本保护。该字符属于导出值的一部分。")
                Text("导出的文件包含个人求职数据，请自行保管。附件、邮件内容和凭据不在导出范围内。")
            }.font(.footnote).foregroundStyle(.secondary)
        }.localizedNavigationTitle("数据导出")
        .fileExporter(isPresented: $exporting, document: document, contentType: .commaSeparatedText, defaultFilename: filename) { result in
            if case .success = result { saved = true }
            if case .failure(let failure) = result, (failure as NSError).code != NSUserCancelledError { error = model.message(failure) }
            document = nil
        }
        .onChange(of: exporting) { _, value in if !value { document = nil } }
        .onAppear { visible = true }
        .onDisappear { visible = false; operation = UUID(); work?.cancel(); work = nil; document = nil; exporting = false; busy = nil }
        .onChange(of: model.sessionGeneration) { _, _ in operation = UUID(); work?.cancel(); document = nil; exporting = false; busy = nil }
        .task { if !model.isDemo { await model.refreshJobs() } }
    }
    private func start(_ kind: DataExportKind) {
        guard busy == nil, !model.isDemo else { return }
        busy = kind; error = nil; saved = false; document = nil
        let id = UUID(), current = model.sessionGeneration; operation = id
        work = Task {
            defer { if id == operation { busy = nil } }
            do {
                let data = try await model.exportCSV(kind, timeZone: timeZone, jobID: jobID.isEmpty ? nil : jobID)
                guard current == model.sessionGeneration, id == operation, visible, !Task.isCancelled else { return }
                filename = kind.filename(); document = CSVExportDocument(data: data); exporting = true
            } catch is CancellationError { }
            catch {
                if current == model.sessionGeneration, id == operation, visible {
                    self.error = (error as? APIError) == .fileTooLarge
                        ? .text("导出超过 5,000 行或 4 MB，请选择单个申请后重试。")
                        : model.message(error)
                }
            }
        }
    }
}
