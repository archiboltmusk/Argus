import Foundation
import SQLite3

private let SQLITE_TRANSIENT = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

public final class ArgusLibraryStore: @unchecked Sendable {
    public static let shared = ArgusLibraryStore()

    private var db: OpaquePointer?
    private let lock = NSLock()

    private init() {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? FileManager.default.temporaryDirectory
        let folder = dir.appendingPathComponent("Argus", isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let dbPath = folder.appendingPathComponent("argus_library.sqlite3").path

        if sqlite3_open(dbPath, &db) == SQLITE_OK {
            execBatch("""
                PRAGMA journal_mode = WAL;
                PRAGMA synchronous = NORMAL;
                PRAGMA foreign_keys = ON;

                CREATE TABLE IF NOT EXISTS profiles (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    avatar_color TEXT NOT NULL DEFAULT '#EAB06B',
                    is_kids INTEGER NOT NULL DEFAULT 0,
                    created_at INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS watch_progress (
                    profile_id TEXT NOT NULL,
                    media_key TEXT NOT NULL,
                    position_seconds REAL NOT NULL,
                    duration_seconds REAL NOT NULL,
                    completed INTEGER NOT NULL DEFAULT 0,
                    updated_at INTEGER NOT NULL,
                    PRIMARY KEY (profile_id, media_key)
                );

                CREATE TABLE IF NOT EXISTS watchlist (
                    profile_id TEXT NOT NULL,
                    media_key TEXT NOT NULL,
                    title TEXT NOT NULL DEFAULT '',
                    poster TEXT NOT NULL DEFAULT '',
                    media_type TEXT NOT NULL DEFAULT 'movie',
                    updated_at INTEGER NOT NULL,
                    PRIMARY KEY (profile_id, media_key)
                );

                CREATE TABLE IF NOT EXISTS media_sources (
                    id TEXT PRIMARY KEY,
                    kind TEXT NOT NULL,
                    name TEXT NOT NULL,
                    base_url TEXT NOT NULL,
                    token TEXT NOT NULL DEFAULT '',
                    username TEXT NOT NULL DEFAULT '',
                    updated_at INTEGER NOT NULL
                );
                """)
            seedDefaultProfileIfNeeded()
        }
    }

    deinit {
        if let db { sqlite3_close(db) }
    }

    private func execBatch(_ sql: String) {
        guard let db else { return }
        sqlite3_exec(db, sql, nil, nil, nil)
    }

    private func seedDefaultProfileIfNeeded() {
        if listProfiles().isEmpty {
            upsertProfile(ArgusProfile(id: "default", name: "Primary", avatarColorHex: "#EAB06B", isKids: false))
        }
    }

    public func listProfiles() -> [ArgusProfile] {
        lock.lock()
        defer { lock.unlock() }
        guard let db else { return [] }
        var stmt: OpaquePointer?
        var out: [ArgusProfile] = []
        let sql = "SELECT id, name, avatar_color, is_kids FROM profiles ORDER BY created_at ASC"
        if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
            while sqlite3_step(stmt) == SQLITE_ROW {
                let id = String(cString: sqlite3_column_text(stmt, 0))
                let name = String(cString: sqlite3_column_text(stmt, 1))
                let color = String(cString: sqlite3_column_text(stmt, 2))
                let kids = sqlite3_column_int(stmt, 3) != 0
                out.append(ArgusProfile(id: id, name: name, avatarColorHex: color, isKids: kids))
            }
        }
        sqlite3_finalize(stmt)
        return out
    }

    public func upsertProfile(_ profile: ArgusProfile) {
        lock.lock()
        defer { lock.unlock() }
        guard let db else { return }
        var stmt: OpaquePointer?
        let sql = """
            INSERT INTO profiles (id, name, avatar_color, is_kids, created_at)
            VALUES (?1, ?2, ?3, ?4, ?5)
            ON CONFLICT(id) DO UPDATE SET name = excluded.name, avatar_color = excluded.avatar_color, is_kids = excluded.is_kids
            """
        if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
            sqlite3_bind_text(stmt, 1, profile.id, -1, SQLITE_TRANSIENT)
            sqlite3_bind_text(stmt, 2, profile.name, -1, SQLITE_TRANSIENT)
            sqlite3_bind_text(stmt, 3, profile.avatarColorHex, -1, SQLITE_TRANSIENT)
            sqlite3_bind_int(stmt, 4, profile.isKids ? 1 : 0)
            sqlite3_bind_int64(stmt, 5, Int64(Date().timeIntervalSince1970))
            sqlite3_step(stmt)
        }
        sqlite3_finalize(stmt)
    }

    public func saveProgress(profileId: String, type: String, id: String, positionSeconds: Double, durationSeconds: Double) {
        guard positionSeconds.isFinite, positionSeconds >= 5 else { return }
        ArgusProgressStore.save(type: type, id: id, positionSeconds: positionSeconds, durationSeconds: durationSeconds)
        lock.lock()
        defer { lock.unlock() }
        guard let db else { return }
        let key = "\(type):\(id)"
        let completed = (durationSeconds > 60 && (positionSeconds / durationSeconds) >= 0.90) ? 1 : 0
        var stmt: OpaquePointer?
        let sql = """
            INSERT INTO watch_progress (profile_id, media_key, position_seconds, duration_seconds, completed, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6)
            ON CONFLICT(profile_id, media_key) DO UPDATE SET
                position_seconds = excluded.position_seconds,
                duration_seconds = excluded.duration_seconds,
                completed = excluded.completed,
                updated_at = excluded.updated_at
            """
        if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
            sqlite3_bind_text(stmt, 1, profileId, -1, SQLITE_TRANSIENT)
            sqlite3_bind_text(stmt, 2, key, -1, SQLITE_TRANSIENT)
            sqlite3_bind_double(stmt, 3, positionSeconds)
            sqlite3_bind_double(stmt, 4, max(0, durationSeconds))
            sqlite3_bind_int(stmt, 5, Int32(completed))
            sqlite3_bind_int64(stmt, 6, Int64(Date().timeIntervalSince1970))
            sqlite3_step(stmt)
        }
        sqlite3_finalize(stmt)
    }

    public func getProgress(profileId: String, type: String, id: String) -> ArgusWatchProgress? {
        lock.lock()
        defer { lock.unlock() }
        guard let db else { return ArgusProgressStore.get(type: type, id: id) }
        let key = "\(type):\(id)"
        var stmt: OpaquePointer?
        var result: ArgusWatchProgress?
        let sql = "SELECT position_seconds, duration_seconds, updated_at FROM watch_progress WHERE profile_id = ?1 AND media_key = ?2"
        if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
            sqlite3_bind_text(stmt, 1, profileId, -1, SQLITE_TRANSIENT)
            sqlite3_bind_text(stmt, 2, key, -1, SQLITE_TRANSIENT)
            if sqlite3_step(stmt) == SQLITE_ROW {
                result = ArgusWatchProgress(
                    mediaKey: key,
                    positionSeconds: sqlite3_column_double(stmt, 0),
                    durationSeconds: sqlite3_column_double(stmt, 1),
                    updatedAt: Double(sqlite3_column_int64(stmt, 2))
                )
            }
        }
        sqlite3_finalize(stmt)
        return result ?? ArgusProgressStore.get(type: type, id: id)
    }

    public func listSources() -> [ArgusMediaSource] {
        lock.lock()
        defer { lock.unlock() }
        guard let db else { return [] }
        var stmt: OpaquePointer?
        var out: [ArgusMediaSource] = []
        let sql = "SELECT id, kind, name, base_url, token, username FROM media_sources ORDER BY updated_at DESC"
        if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
            while sqlite3_step(stmt) == SQLITE_ROW {
                let id = String(cString: sqlite3_column_text(stmt, 0))
                let kindRaw = String(cString: sqlite3_column_text(stmt, 1))
                let name = String(cString: sqlite3_column_text(stmt, 2))
                let baseUrl = String(cString: sqlite3_column_text(stmt, 3))
                let token = String(cString: sqlite3_column_text(stmt, 4))
                let username = String(cString: sqlite3_column_text(stmt, 5))
                if let kind = ArgusSourceKind(rawValue: kindRaw) {
                    out.append(ArgusMediaSource(id: id, kind: kind, name: name, baseUrl: baseUrl, token: token, username: username))
                }
            }
        }
        sqlite3_finalize(stmt)
        return out
    }

    public func upsertSource(_ source: ArgusMediaSource) {
        lock.lock()
        defer { lock.unlock() }
        guard let db else { return }
        var stmt: OpaquePointer?
        let sql = """
            INSERT INTO media_sources (id, kind, name, base_url, token, username, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
            ON CONFLICT(id) DO UPDATE SET
                kind = excluded.kind,
                name = excluded.name,
                base_url = excluded.base_url,
                token = excluded.token,
                username = excluded.username,
                updated_at = excluded.updated_at
            """
        if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
            sqlite3_bind_text(stmt, 1, source.id, -1, SQLITE_TRANSIENT)
            sqlite3_bind_text(stmt, 2, source.kind.rawValue, -1, SQLITE_TRANSIENT)
            sqlite3_bind_text(stmt, 3, source.name, -1, SQLITE_TRANSIENT)
            sqlite3_bind_text(stmt, 4, source.baseUrl, -1, SQLITE_TRANSIENT)
            sqlite3_bind_text(stmt, 5, source.token, -1, SQLITE_TRANSIENT)
            sqlite3_bind_text(stmt, 6, source.username, -1, SQLITE_TRANSIENT)
            sqlite3_bind_int64(stmt, 7, Int64(Date().timeIntervalSince1970))
            sqlite3_step(stmt)
        }
        sqlite3_finalize(stmt)
    }

    public func deleteSource(id: String) {
        lock.lock()
        defer { lock.unlock() }
        guard let db else { return }
        var stmt: OpaquePointer?
        if sqlite3_prepare_v2(db, "DELETE FROM media_sources WHERE id = ?1", -1, &stmt, nil) == SQLITE_OK {
            sqlite3_bind_text(stmt, 1, id, -1, SQLITE_TRANSIENT)
            sqlite3_step(stmt)
        }
        sqlite3_finalize(stmt)
    }

    public func watchlistItems(profileId: String = "default") -> [ArgusMediaItem] {
        lock.lock()
        defer { lock.unlock() }
        guard let db else { return [] }
        var stmt: OpaquePointer?
        var out: [ArgusMediaItem] = []
        let sql = "SELECT media_key, title, poster, media_type FROM watchlist WHERE profile_id = ?1 ORDER BY updated_at DESC"
        if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
            sqlite3_bind_text(stmt, 1, profileId, -1, SQLITE_TRANSIENT)
            while sqlite3_step(stmt) == SQLITE_ROW {
                let id = String(cString: sqlite3_column_text(stmt, 0))
                let title = String(cString: sqlite3_column_text(stmt, 1))
                let poster = String(cString: sqlite3_column_text(stmt, 2))
                let type = String(cString: sqlite3_column_text(stmt, 3))
                out.append(ArgusMediaItem(
                    id: id,
                    name: title.isEmpty ? id : title,
                    type: type.isEmpty ? "movie" : type,
                    poster: poster.isEmpty ? nil : poster
                ))
            }
        }
        sqlite3_finalize(stmt)
        return out
    }
}
