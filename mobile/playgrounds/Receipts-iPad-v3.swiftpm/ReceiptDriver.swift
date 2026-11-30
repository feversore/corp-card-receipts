import Foundation

enum ReceiptDriver {
    static func load() throws -> String {
        func resource(_ name: String, _ ext: String) throws -> String {
            guard let file = Bundle.module.url(forResource: name, withExtension: ext, subdirectory: "Client") else {
                throw CocoaError(.fileNoSuchFile)
            }
            return try String(contentsOf: file, encoding: .utf8)
        }
        let script = try resource("intranet", "js")
        let config = try resource("pionworld", "json")
        return script + "\nconst configuration = " + config + ";\n"
    }
}
