// swift-tools-version: 5.9
import PackageDescription
import AppleProductTypes

let package = Package(
    name: "Receipts",
    platforms: [.iOS("16.0")],
    products: [
        .iOSApplication(
            name: "파이언넷 비용청구", targets: ["AppModule"],
            bundleIdentifier: "kr.pionnet.receipts",
            displayVersion: "0.2.2", bundleVersion: "2",
            appIcon: .asset("AppIcon"),
            accentColor: .presetColor(.blue),
            supportedDeviceFamilies: [.pad, .phone],
            supportedInterfaceOrientations: [.portrait, .landscapeLeft, .landscapeRight, .portraitUpsideDown(.when(deviceFamilies: [.pad]))],
            capabilities: [
                .camera(purposeString: "법인카드 영수증을 촬영합니다."),
                .photoLibrary(purposeString: "등록할 영수증 사진을 선택합니다.")
            ]
        )
    ],
    targets: [.executableTarget(name: "AppModule", path: ".", resources: [.process("Assets.xcassets"), .copy("Client")])]
)
