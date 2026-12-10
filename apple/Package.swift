// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "ArgusApple",
    platforms: [
        .iOS(.v16),
        .macOS(.v13),
        .tvOS(.v17),
        .watchOS(.v9),
        .visionOS(.v1),
    ],
    products: [
        .library(name: "ArgusPlayerKit", targets: ["ArgusPlayerKit"]),
        .executable(name: "ArgusTV", targets: ["ArgusTV"]),
        .executable(name: "ArgusVision", targets: ["ArgusVision"]),
    ],
    dependencies: [
        .package(url: "https://github.com/mpvkit/MPVKit.git", from: "1.0.0"),
    ],
    targets: [
        .target(
            name: "ArgusPlayerKit",
            dependencies: [.product(name: "MPVKit", package: "MPVKit")],
            path: "ArgusPlayerKit"
        ),
        .executableTarget(
            name: "ArgusTV",
            dependencies: ["ArgusPlayerKit"],
            path: "ArgusTV"
        ),
        .executableTarget(
            name: "ArgusVision",
            dependencies: ["ArgusPlayerKit"],
            path: "ArgusVision"
        ),
    ]
)
