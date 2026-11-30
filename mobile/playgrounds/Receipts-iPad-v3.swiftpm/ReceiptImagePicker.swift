import PhotosUI
import UniformTypeIdentifiers
import UIKit

final class ReceiptImagePicker: NSObject, PHPickerViewControllerDelegate, UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate {
    private var complete: (([URL]?) -> Void)?
    private var reportError: ((String) -> Void)?
    private let folder: URL
    override init() {
        // WebKit may read a selection after its picker callback returns.
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("receipt-import", isDirectory: true)
        let cutoff = Date().addingTimeInterval(-24 * 60 * 60)
        if let old = try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: [.creationDateKey]) {
            for url in old {
                if let date = try? url.resourceValues(forKeys: [.creationDateKey]).creationDate, date < cutoff {
                    try? FileManager.default.removeItem(at: url)
                }
            }
        }
        folder = root.appendingPathComponent(UUID().uuidString, isDirectory: true)
        super.init()
    }

    func open(_ kind: String, from host: UIViewController, complete: @escaping ([URL]?) -> Void,
              reportError: @escaping (String) -> Void) {
        guard self.complete == nil, host.presentedViewController == nil else { complete(nil); return }
        self.complete = complete
        self.reportError = reportError
        let picker: UIViewController
        if kind == "photos" {
            var config = PHPickerConfiguration()
            config.filter = .images
            config.selectionLimit = 100
            config.preferredAssetRepresentationMode = .compatible
            let photos = PHPickerViewController(configuration: config)
            photos.delegate = self
            picker = photos
        } else {
            let files = UIDocumentPickerViewController(forOpeningContentTypes: [.image], asCopy: true)
            files.allowsMultipleSelection = true
            files.delegate = self
            picker = files
        }
        host.present(picker, animated: true)
        picker.presentationController?.delegate = self
    }

    private func finish(_ urls: [URL]?, error: String? = nil) {
        let callback = complete
        let report = reportError
        complete = nil
        reportError = nil
        callback?(urls)
        if let error = error { report?(error) }
    }

    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) { finish(nil) }
    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { finish(nil) }
    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        finish(urls)
    }
    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        guard !results.isEmpty else { finish(nil); return }
        Task { @MainActor in
            do {
                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                var urls: [URL] = []
                for result in results { urls.append(try await stagedFile(result.itemProvider)) }
                finish(urls)
            } catch { finish(nil, error: "선택한 사진을 가져올 수 없습니다. 사진을 다시 선택해 주세요.") }
        }
    }

    private func stagedFile(_ provider: NSItemProvider) async throws -> URL {
        guard let type = provider.registeredTypeIdentifiers.compactMap({ UTType($0) }).first(where: { $0.conforms(to: .image) }) else {
            throw CocoaError(.fileReadUnknown)
        }
        let destination = folder.appendingPathComponent(UUID().uuidString)
            .appendingPathExtension(type.preferredFilenameExtension ?? "jpg")
        return try await withCheckedThrowingContinuation { continuation in
            provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, error in
                do {
                    if let error = error { throw error }
                    guard let url = url else { throw CocoaError(.fileReadUnknown) }
                    try FileManager.default.copyItem(at: url, to: destination)
                    continuation.resume(returning: destination)
                } catch { continuation.resume(throwing: error) }
            }
        }
    }
}
