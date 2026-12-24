// swift-tools-version: 6.2

import PackageDescription

// Everything of Reader that is not a screen: text, speech, the library and
// PDFs. It builds for the Mac too, where `swift test` runs its tests.
let package = Package(
    name: "ReaderCore",
    defaultLocalization: "en",
    platforms: [.iOS(.v26), .macOS(.v15)],
    products: [
        .library(name: "ReaderCore", targets: ["ReaderCore"])
    ],
    dependencies: [
        .package(url: "https://github.com/swiftlang/swift-markdown", from: "0.7.3")
    ],
    targets: [
        // Built by ../tools/espeak.sh and ../tools/onnxruntime.sh.
        .binaryTarget(name: "CEspeakNG", path: "Vendor/espeak-ng.xcframework"),
        .binaryTarget(name: "onnxruntime", path: "Vendor/onnxruntime.xcframework"),
        // ONNX Runtime's C header, which its framework gives no module for.
        .target(
            name: "COnnxRuntime",
            dependencies: ["onnxruntime"],
            linkerSettings: [
                .linkedLibrary("c++"),
                .linkedFramework("CoreML", .when(platforms: [.iOS, .macOS])),
            ]
        ),
        .target(
            name: "ReaderCore",
            dependencies: [
                "CEspeakNG",
                "COnnxRuntime",
                .product(name: "Markdown", package: "swift-markdown"),
            ],
            resources: [
                .copy("Resources/catalog.json"), .copy("Resources/franc.json"),
                // The web app's importers, built by ../tools/export.mjs.
                .copy("Resources/importers.js"),
            ]
        ),
        .testTarget(
            name: "ReaderCoreTests",
            dependencies: ["ReaderCore"],
            resources: [.copy("Fixtures")]
        ),
    ],
    swiftLanguageModes: [.v6]
)
