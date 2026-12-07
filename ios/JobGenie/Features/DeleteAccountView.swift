import SwiftUI

struct DeleteAccountView: View {
    @EnvironmentObject private var model: AppModel
    @State private var password = ""
    @State private var confirmation = ""
    @State private var confirming = false
    @State private var error: UserMessage?
    private enum Field { case password, confirmation }
    @FocusState private var focused: Field?
    private var bodyData: AccountDeletionBody { AccountDeletionBody(password: password, confirmation: confirmation) }
    var body: some View {
        Form {
            Section {
                NavigationLink { DataExportView() } label: { Label("先导出你的数据", systemImage: "square.and.arrow.up") }
                Text("注销将永久删除账号、申请与历史、跟进任务、附件与简历版本、邮箱凭据与已存邮件、反馈、授权记录和通知设备绑定。所有登录会话将失效。")
                Text("此操作无法撤销。真实邮箱中的邮件和已导出或保存的副本由你管理。你也可以在邮箱服务商设置中移除 JobGenie 的授权。")
            }
            if model.isDemo { Text("演示模式不能注销真实账号。") }
            Section {
                SecureField("当前密码", text: $password).textContentType(.password).focused($focused, equals: .password).accessibilityIdentifier("account.delete.password")
                TextField("输入 DELETE 确认", text: $confirmation).textInputAutocapitalization(.never).autocorrectionDisabled().focused($focused, equals: .confirmation).accessibilityIdentifier("account.delete.confirmation")
                Button("永久注销账号", role: .destructive) { focused = nil; confirming = true }
                    .disabled(model.isDemo || model.user == nil || !bodyData.isValid || model.accountDeletionBusy)
                    .accessibilityIdentifier("account.delete.submit")
                if model.accountDeletionBusy { ProgressView("正在注销账号…") }
                if let error { ErrorBanner(message: error) }
            }.disabled(model.accountDeletionBusy)
        }.localizedNavigationTitle("注销账号")
        .navigationBarBackButtonHidden(model.accountDeletionBusy)
        .alert("永久删除账号及关联数据？", isPresented: $confirming) {
            Button("确认永久注销", role: .destructive) {
                Task {
                    error = nil
                    do { try await model.deleteAccount(password: password, confirmation: confirmation) }
                    catch is CancellationError { }
                    catch { self.error = model.message(error) }
                    password = ""
                }
            }.accessibilityIdentifier("account.delete.final")
            Button("取消", role: .cancel) { password = "" }
        } message: { Text("此操作无法撤销，所有设备的登录会话将失效。") }
        .onDisappear { password = ""; confirmation = "" }
    }
}
