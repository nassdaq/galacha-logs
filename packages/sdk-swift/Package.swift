// swift-tools-version:5.7
// The swift-tools-version declares the minimum version of Swift required to build this package.

import PackageDescription

let package = Package(
    name: "Galacha",
    platforms: [
        .iOS(.v13),
        .macOS(.v10_15),
        .tvOS(.v13),
        .watchOS(.v6)
    ],
    products: [
        .library(
            name: "Galacha",
            targets: ["Galacha"]
        ),
    ],
    dependencies: [],
    targets: [
        .target(
            name: "Galacha",
            dependencies: [],
            path: "Sources/Galacha"
        ),
        .testTarget(
            name: "GalachaTests",
            dependencies: ["Galacha"],
            path: "Tests/GalachaTests"
        ),
    ]
)
