import SwiftUI

@main
struct ReceiptPlayground: App {
    var body: some Scene { WindowGroup { ReceiptScreen() } }
}

struct ReceiptScreen: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> ReceiptController { ReceiptController() }
    func updateUIViewController(_ controller: ReceiptController, context: Context) {}
}

// A real recognition request requires a verified prepaid-only billing window.
// Keep nil for setup, camera, and local input tests. Stored in this build only.
enum ReceiptCreditWindow {
    static let verifiedUntil: Date? = nil
}
