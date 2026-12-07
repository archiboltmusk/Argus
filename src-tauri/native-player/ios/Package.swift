// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "tauri-plugin-native-player",
    platforms: [
        .iOS(.v15),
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
    ],
    targets: [
        .target(
            name: "tauri-plugin-native-player",
            dependencies: [
                .product(name: "Tauri", package: "Tauri"),
            ],
            path: "Sources"
        ),
    ]
)
