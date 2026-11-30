import SwiftUI

enum AccountPage: String {
    case login, card
}

struct AccountEntry: View {
    let page: AccountPage
    let submit: ([String: String]) -> Void
    @State private var first: String
    @State private var second: String
    @FocusState private var focus: Field?

    private enum Field { case first, second }

    init(page: AccountPage, first: String, second: String, submit: @escaping ([String: String]) -> Void) {
        self.page = page
        self.submit = submit
        _first = State(initialValue: first)
        _second = State(initialValue: second)
    }

    private func digits(_ field: Binding<String>) -> Binding<String> {
        Binding(get: { field.wrappedValue }, set: { value in
            field.wrappedValue = String(value.filter { "0123456789".contains($0) }.prefix(4))
        })
    }

    private var ready: Bool {
        page == .login ? !first.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !second.isEmpty
                       : first.count == 4 && second.count == 4
    }

    private func send() {
        guard ready else { return }
        focus = nil
        if page == .login {
            let credentials = ["login": first, "password": second]
            second = ""
            submit(credentials)
        } else {
            submit(["first": first, "last": second])
        }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                Text(page == .login ? "인트라넷 로그인" : "법인카드 등록")
                    .font(.title.bold()).padding(.bottom, 8)
                if page == .login {
                    VStack(alignment: .leading) {
                        Text("아이디")
                        TextField("인트라넷 아이디", text: $first)
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
                            .textContentType(.username).focused($focus, equals: .first)
                            .submitLabel(.next).onSubmit { focus = .second }
                    }
                    VStack(alignment: .leading) {
                        Text("비밀번호")
                        SecureField("비밀번호", text: $second)
                            .textContentType(.password).focused($focus, equals: .second)
                            .submitLabel(.go).onSubmit(send)
                    }
                } else {
                    VStack(alignment: .leading) {
                        Text("앞 4자리")
                        TextField("앞 4자리", text: digits($first))
                            .keyboardType(.numberPad).focused($focus, equals: .first)
                            .onSubmit { focus = .second }
                    }
                    VStack(alignment: .leading) {
                        Text("뒤 4자리")
                        TextField("뒤 4자리", text: digits($second))
                            .keyboardType(.numberPad).focused($focus, equals: .second)
                            .onSubmit(send)
                    }
                }
                Button(action: send) {
                    Text(page == .login ? "로그인" : "등록")
                        .fontWeight(.semibold).frame(maxWidth: .infinity, minHeight: 42)
                }
                .buttonStyle(.borderedProminent).tint(.primary).disabled(!ready)
            }
            .textFieldStyle(.roundedBorder).font(.body)
            .frame(maxWidth: 450).padding(24).frame(maxWidth: .infinity)
        }
        .background(Color(uiColor: .systemBackground))
    }
}
