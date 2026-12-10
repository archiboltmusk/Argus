import Foundation
import SwiftUI
import ImageIO
import CoreGraphics

public final class ArgusImageLoader: @unchecked Sendable {
    public static let shared = ArgusImageLoader()

    private let cache = NSCache<NSString, CGImage>()
    private let colorCache = NSCache<NSString, ArgusAmbientColors>()
    private let session: URLSession

    private init() {
        cache.countLimit = 300
        cache.totalCostLimit = 96 * 1024 * 1024
        let urlCache = URLCache(memoryCapacity: 16 * 1024 * 1024, diskCapacity: 200 * 1024 * 1024)
        let config = URLSessionConfiguration.default
        config.urlCache = urlCache
        config.requestCachePolicy = .returnCacheDataElseLoad
        self.session = URLSession(configuration: config)
    }

    public func loadImage(urlString: String?, maxPixelSize: Int = 560) async -> (CGImage, ArgusAmbientColors?)? {
        guard let urlString, !urlString.isEmpty, let url = URL(string: urlString) else {
            return nil
        }
        let key = "\(urlString)#\(maxPixelSize)" as NSString
        if let cached = cache.object(forKey: key) {
            return (cached, colorCache.object(forKey: key))
        }

        do {
            let (data, response) = try await session.data(from: url)
            if let http = response as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
                return nil
            }
            return await Task.detached(priority: .userInitiated) { [weak self] in
                guard let cgImage = Self.downsample(data: data, maxPixelSize: maxPixelSize) else {
                    return nil
                }
                let ambient = Self.extractAmbient(from: cgImage)
                let cost = cgImage.bytesPerRow * cgImage.height
                self?.cache.setObject(cgImage, forKey: key, cost: cost)
                if let ambient {
                    self?.colorCache.setObject(ambient, forKey: key)
                }
                return (cgImage, ambient)
            }.value
        } catch {
            return nil
        }
    }

    private static func downsample(data: Data, maxPixelSize: Int) -> CGImage? {
        let sourceOpts: [CFString: Any] = [kCGImageSourceShouldCache: false]
        guard let source = CGImageSourceCreateWithData(data as CFData, sourceOpts as CFDictionary) else {
            return nil
        }
        let thumbOpts: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixelSize,
        ]
        return CGImageSourceCreateThumbnailAtIndex(source, 0, thumbOpts as CFDictionary)
    }

    private static func extractAmbient(from image: CGImage) -> ArgusAmbientColors? {
        let w = 4, h = 4
        var pixels = [UInt8](repeating: 0, count: w * h * 4)
        let colorSpace = CGColorSpaceCreateDeviceRGB()
        guard let ctx = CGContext(
            data: &pixels,
            width: w,
            height: h,
            bitsPerComponent: 8,
            bytesPerRow: w * 4,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else {
            return nil
        }
        ctx.interpolationQuality = .low
        ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))

        let topIdx = 5 * 4
        let botIdx = 10 * 4
        let primary = Color(
            red: Double(pixels[topIdx]) / 255.0,
            green: Double(pixels[topIdx + 1]) / 255.0,
            blue: Double(pixels[topIdx + 2]) / 255.0
        )
        let secondary = Color(
            red: Double(pixels[botIdx]) / 255.0,
            green: Double(pixels[botIdx + 1]) / 255.0,
            blue: Double(pixels[botIdx + 2]) / 255.0
        )
        return ArgusAmbientColors(primary: primary, secondary: secondary)
    }
}

public final class ArgusAmbientColors: NSObject, Sendable {
    public let primary: Color
    public let secondary: Color

    public init(primary: Color, secondary: Color) {
        self.primary = primary
        self.secondary = secondary
    }
}

public struct ArgusCachedPoster: View {
    public let url: String?
    public let maxPixelSize: Int
    public let onAmbient: ((ArgusAmbientColors) -> Void)?

    @State private var image: CGImage?

    public init(url: String?, maxPixelSize: Int = 560, onAmbient: ((ArgusAmbientColors) -> Void)? = nil) {
        self.url = url
        self.maxPixelSize = maxPixelSize
        self.onAmbient = onAmbient
    }

    public var body: some View {
        Group {
            if let image {
                Image(decorative: image, scale: 1.0)
                    .resizable()
                    .scaledToFill()
                    .transition(.opacity.animation(.easeOut(duration: 0.2)))
            } else {
                ZStack {
                    Color.white.opacity(0.08)
                    Image(systemName: "film")
                        .font(.title2)
                        .foregroundStyle(.white.opacity(0.4))
                }
            }
        }
        .task(id: url) {
            guard let result = await ArgusImageLoader.shared.loadImage(urlString: url, maxPixelSize: maxPixelSize) else {
                return
            }
            self.image = result.0
            if let ambient = result.1 {
                onAmbient?(ambient)
            }
        }
    }
}

public struct ArgusCachedImage: View {
    public let urlString: String?
    public let cornerRadius: CGFloat
    public let maxPixelSize: Int

    public init(urlString: String?, cornerRadius: CGFloat = 12, maxPixelSize: Int = 560) {
        self.urlString = urlString
        self.cornerRadius = cornerRadius
        self.maxPixelSize = maxPixelSize
    }

    public var body: some View {
        ArgusCachedPoster(url: urlString, maxPixelSize: maxPixelSize)
            .clipShape(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
    }
}
