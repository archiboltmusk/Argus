// swift-tools-version: 6.1
import PackageDescription

let package = Package(
    name: "tauri-plugin-native-player",
    platforms: [
        .iOS("17.4"),
        .macOS("14.4"),
    ],
    products: [
        .library(
            name: "tauri-plugin-native-player",
            type: .static,
            targets: ["tauri-plugin-native-player"]
        ),
    ],
    dependencies: [
        .package(name: "Tauri", path: "../.tauri/tauri-api"),
        .package(
            url: "https://github.com/superuser404notfound/AetherEngine",
            from: "7.80.0",
            traits: [
                "TrueHDObjectAudio",
                "DTSXObjectAudio",
                "DualLayerDolbyVision",
                "DolbyVisionFelCurves",
                "DolbyVisionStillReshaping",
            ]
        ),
    ],
    targets: [
        .target(
            name: "tauri-plugin-native-player",
            dependencies: [
                .product(name: "Tauri", package: "Tauri"),
                .product(name: "AetherEngine", package: "AetherEngine"),
            ],
            path: "Sources"
        ),
    ]
)
