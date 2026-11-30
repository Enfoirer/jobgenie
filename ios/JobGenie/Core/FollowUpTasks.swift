import Foundation

struct FollowUpTask: Decodable, Identifiable, Equatable {
    let id: String
    let jobId: String
    var title: String
    var notes: String
    var dueAt: Date?
    var reminderEnabled: Bool
    var completedAt: Date?
    var version: Int
    var company: String
    var position: String
    var archived: Bool
    enum CodingKeys: String, CodingKey { case id = "_id", jobId, title, notes, dueAt, reminderEnabled, completedAt, version, company, position, archived }
}
enum TaskFilter: String, CaseIterable, Identifiable {
    case open, overdue, unscheduled, completed
    var id: String { rawValue }
    var title: String { switch self { case .open: "未完成任务"; case .overdue: "已逾期任务"; case .unscheduled: "待补截止时间"; case .completed: "已完成任务" } }
    func includes(_ item: FollowUpTask, now: Date) -> Bool {
        if self == .completed { return item.completedAt != nil }
        guard item.completedAt == nil else { return false }
        switch self { case .open: return true; case .overdue: return item.dueAt.map { $0 < now } ?? false; case .unscheduled: return item.dueAt == nil; case .completed: return false }
    }
}
struct FollowUpDraft {
    var jobID = ""
    var title = ""
    var notes = ""
    var dueAt: Date?
    var reminderEnabled = true
    static let dateRange = Date(timeIntervalSince1970: 946684800)...Date(timeIntervalSince1970: 4133980799)
    var isValid: Bool { !jobID.isEmpty && !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && title.utf16.count <= 200 && notes.utf16.count <= 4000 && (dueAt.map { Self.dateRange.contains($0) } ?? true) }
    init(jobID: String = "", task: FollowUpTask? = nil) {
        self.jobID = task?.jobId ?? jobID; title = task?.title ?? ""; notes = task?.notes ?? ""
        dueAt = task?.dueAt; reminderEnabled = task?.reminderEnabled ?? true
    }
    func body(existing: FollowUpTask?, requestID: String) throws -> Data {
        guard isValid, AttachmentPolicy.validID(jobID) else { throw APIError.invalidInput }
        var value: [String: Any] = ["title": title, "notes": notes, "reminderEnabled": reminderEnabled]
        if let dueAt { let formatter = ISO8601DateFormatter(); formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]; value["dueAt"] = formatter.string(from: dueAt) } else { value["dueAt"] = NSNull() }
        if let existing { value["version"] = existing.version }
        else { value["jobId"] = jobID; value["requestId"] = requestID }
        return try JSONSerialization.data(withJSONObject: value)
    }
}
struct FollowUpResponse: Decodable { let tasks: [FollowUpTask] }
struct FollowUpMutation: Decodable { let task: FollowUpTask }

extension AppModel {
    func resetTasks() { tasksRequest = UUID(); followUpTasks = []; tasksLoaded = false; tasksLoading = false; tasksBusy = false; tasksError = nil }
    func refreshTasks(force: Bool = false) async {
        guard user != nil, force || !tasksBusy else { return }
        if isDemo {
            followUpTasks = followUpTasks.compactMap { task in
                guard let job = jobs.first(where: { $0.id == task.jobId }) else { return nil }
                var current = task; current.company = job.company; current.position = job.position; current.archived = job.archivedAt != nil; return current
            }
            tasksLoaded = true; return
        }
        let context = sessionGeneration, request = UUID(); tasksRequest = request; tasksLoading = true; tasksError = nil
        defer { if context == sessionGeneration && request == tasksRequest { tasksLoading = false } }
        do {
            let result: FollowUpResponse = try await api.get("api/tasks")
            guard context == sessionGeneration && request == tasksRequest else { return }
            followUpTasks = result.tasks; tasksLoaded = true
        } catch { if context == sessionGeneration && request == tasksRequest {
            if error as? APIError == .unauthorized { await signOut() } else { tasksError = message(error) }
        } }
    }
    func saveTask(_ draft: FollowUpDraft, existing: FollowUpTask?, requestID: String) async throws {
        guard user != nil, !tasksBusy else { throw APIError.conflict }
        guard draft.isValid else { throw APIError.invalidInput }
        try await taskMutation {
            if isDemo {
                if let existing, !followUpTasks.contains(where: { $0.id == existing.id && $0.version == existing.version }) { throw APIError.conflict }
                guard let job = jobs.first(where: { $0.id == draft.jobID }) else { throw APIError.notFound }
                let task = FollowUpTask(id: existing?.id ?? UUID().uuidString, jobId: job.id, title: draft.title, notes: draft.notes, dueAt: draft.dueAt,
                    reminderEnabled: draft.reminderEnabled, completedAt: existing?.completedAt, version: (existing?.version ?? -1) + 1, company: job.company, position: job.position, archived: job.archivedAt != nil)
                if let existing, existing.dueAt != task.dueAt || existing.reminderEnabled != task.reminderEnabled { resetDemoTaskReminder(task.id) }
                followUpTasks.removeAll { $0.id == task.id }; followUpTasks.append(task)
            } else {
                let body = try draft.body(existing: existing, requestID: requestID)
                let path = existing.map { "api/tasks/\($0.id)" } ?? "api/tasks"
                let data = try await api.send(path, method: existing == nil ? "POST" : "PATCH", body: body)
                let result = try JSONDecoder.jobGenie.decode(FollowUpMutation.self, from: data)
                guard result.task.jobId == draft.jobID, existing == nil || result.task.id == existing?.id else { throw APIError.invalidResponse }
                return result.task
            }
            return nil
        }
    }
    func changeTask(_ item: FollowUpTask, remove: Bool = false) async throws {
        try await taskMutation(removingID: remove ? item.id : nil, affectedID: item.id) {
            if isDemo {
                guard let index = followUpTasks.firstIndex(where: { $0.id == item.id && $0.version == item.version }) else { throw APIError.conflict }
                if remove { followUpTasks.remove(at: index) }
                else { followUpTasks[index].completedAt = item.completedAt == nil ? .now : nil; followUpTasks[index].version += 1 }
            } else {
                var body: [String:Any] = ["version": item.version]; if !remove { body["completed"] = item.completedAt == nil }
                let data = try await api.send("api/tasks/\(item.id)", method: remove ? "DELETE" : "PATCH", body: JSONSerialization.data(withJSONObject: body))
                if remove {
                    struct Result: Decodable { let success: Bool }; guard try JSONDecoder().decode(Result.self, from: data).success else { throw APIError.invalidResponse }
                } else { return try JSONDecoder.jobGenie.decode(FollowUpMutation.self, from: data).task }
            }
            return nil
        }
    }
    private func taskMutation(removingID: String? = nil, affectedID: String? = nil, _ operation: () async throws -> FollowUpTask?) async throws {
        guard user != nil, !tasksBusy else { throw APIError.conflict }
        let context = sessionGeneration; tasksBusy = true; tasksRequest = UUID(); tasksLoading = false
        defer { if context == sessionGeneration { tasksBusy = false } }
        do {
            let result = try await operation()
            guard context == sessionGeneration else { throw CancellationError() }
            if let removingID { followUpTasks.removeAll { $0.id == removingID } }
            if let result { followUpTasks.removeAll { $0.id == result.id }; followUpTasks.append(result) }
            // Clear old notifications before refreshing. A failed refresh cannot leave
            // a completed/rescheduled task's old reminder actionable on this device.
            let affected = result?.id ?? affectedID
            reminders.removeAll { $0.taskId == affected && $0.kind == "task" }; events.removeAll { $0.taskId == affected && $0.kind == "task" }
            await push.cleanDelivered(reminderIDs: Set(reminders.filter { $0.status == .unread }.map(\.id)))
            guard context == sessionGeneration else { throw CancellationError() }
            if isDemo { rebuildDemoSchedule() }
            await refreshTasks(force: true); guard context == sessionGeneration else { throw CancellationError() }
            await refreshSchedule(force: true); guard context == sessionGeneration else { throw CancellationError() }
            await refreshReminders(force: true)
        } catch {
            if context == sessionGeneration && error as? APIError == .unauthorized { await signOut() }
            throw error
        }
    }
}
