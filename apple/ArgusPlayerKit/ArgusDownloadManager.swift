import Foundation

public enum ArgusDownloadState: String, Codable, Sendable {
    case queued
    case downloading
    case completed
    case failed
}

public struct ArgusDownloadItem: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let mediaId: String
    public let title: String
    public let subtitle: String?
    public let poster: String?
    public let sourceUrl: String
    public var localFilename: String
    public var progress: Double
    public var state: ArgusDownloadState
    public var bytesDownloaded: Int64
    public var totalBytes: Int64
    public let createdAt: Date

    public var localFileURL: URL? {
        ArgusDownloadManager.downloadsDirectory.appendingPathComponent(localFilename)
    }
}

@MainActor
public final class ArgusDownloadManager: NSObject, ObservableObject {
    public static let shared = ArgusDownloadManager()

    @Published public private(set) var items: [ArgusDownloadItem] = []

    private let metadataKey = "argus.apple.downloads.v1"
    private var activeTasks: [String: URLSessionDownloadTask] = [:]
    private lazy var session: URLSession = {
        let config = URLSessionConfiguration.default
        config.waitsForConnectivity = true
        return URLSession(configuration: config, delegate: DownloadDelegateProxy(owner: self), delegateQueue: .main)
    }()

    nonisolated public static var downloadsDirectory: URL {
        let base = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first
            ?? FileManager.default.temporaryDirectory
        let dir = base.appendingPathComponent("ArgusDownloads", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    private override init() {
        super.init()
        load()
    }

    public func enqueue(
        mediaId: String,
        title: String,
        subtitle: String? = nil,
        poster: String? = nil,
        streamUrl: String
    ) {
        guard let url = URL(string: streamUrl) else { return }
        let id = "\(mediaId)-\(abs(streamUrl.hashValue))"
        if items.contains(where: { $0.id == id && ($0.state == .downloading || $0.state == .completed) }) {
            return
        }
        let ext = url.pathExtension.isEmpty ? "mp4" : url.pathExtension
        let filename = "\(id.replacingOccurrences(of: ":", with: "_")).\(ext)"
        let entry = ArgusDownloadItem(
            id: id,
            mediaId: mediaId,
            title: title,
            subtitle: subtitle,
            poster: poster,
            sourceUrl: streamUrl,
            localFilename: filename,
            progress: 0,
            state: .downloading,
            bytesDownloaded: 0,
            totalBytes: 0,
            createdAt: Date()
        )
        items.removeAll { $0.id == id }
        items.insert(entry, at: 0)
        save()

        let task = session.downloadTask(with: url)
        task.taskDescription = id
        activeTasks[id] = task
        task.resume()
    }

    public func remove(id: String) {
        activeTasks[id]?.cancel()
        activeTasks.removeValue(forKey: id)
        if let item = items.first(where: { $0.id == id }), let fileUrl = item.localFileURL {
            try? FileManager.default.removeItem(at: fileUrl)
        }
        items.removeAll { $0.id == id }
        save()
    }

    public func localPlaybackURL(for mediaId: String) -> URL? {
        guard let item = items.first(where: { $0.mediaId == mediaId && $0.state == .completed }),
              let url = item.localFileURL,
              FileManager.default.fileExists(atPath: url.path) else {
            return nil
        }
        return url
    }

    fileprivate func updateProgress(id: String, written: Int64, total: Int64) {
        guard let idx = items.firstIndex(where: { $0.id == id }) else { return }
        items[idx].bytesDownloaded = written
        items[idx].totalBytes = total
        if total > 0 {
            items[idx].progress = min(1.0, max(0, Double(written) / Double(total)))
        }
    }

    fileprivate func completeDownload(id: String, tempLocation: URL) {
        activeTasks.removeValue(forKey: id)
        guard let idx = items.firstIndex(where: { $0.id == id }),
              let dest = items[idx].localFileURL else { return }
        try? FileManager.default.removeItem(at: dest)
        do {
            try FileManager.default.moveItem(at: tempLocation, to: dest)
            items[idx].state = .completed
            items[idx].progress = 1.0
        } catch {
            items[idx].state = .failed
        }
        save()
    }

    fileprivate func failDownload(id: String) {
        activeTasks.removeValue(forKey: id)
        if let idx = items.firstIndex(where: { $0.id == id }) {
            items[idx].state = .failed
            save()
        }
    }

    private func save() {
        if let data = try? JSONEncoder().encode(items) {
            UserDefaults.standard.set(data, forKey: metadataKey)
        }
    }

    private func load() {
        guard let data = UserDefaults.standard.data(forKey: metadataKey),
              let decoded = try? JSONDecoder().decode([ArgusDownloadItem].self, from: data) else {
            return
        }
        items = decoded.map { item in
            var copy = item
            if copy.state == .downloading {
                copy.state = .failed
            }
            return copy
        }
    }
}

private final class DownloadDelegateProxy: NSObject, URLSessionDownloadDelegate, @unchecked Sendable {
    weak var owner: ArgusDownloadManager?
    init(owner: ArgusDownloadManager) { self.owner = owner }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData bytesWritten: Int64, totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64) {
        guard let id = downloadTask.taskDescription else { return }
        Task { @MainActor [weak owner] in
            owner?.updateProgress(id: id, written: totalBytesWritten, total: totalBytesExpectedToWrite)
        }
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        guard let id = downloadTask.taskDescription else { return }
        let tempCopy = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try? FileManager.default.copyItem(at: location, to: tempCopy)
        Task { @MainActor [weak owner] in
            owner?.completeDownload(id: id, tempLocation: tempCopy)
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard error != nil, let id = task.taskDescription else { return }
        Task { @MainActor [weak owner] in
            owner?.failDownload(id: id)
        }
    }
}
