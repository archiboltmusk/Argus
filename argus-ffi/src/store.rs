use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileRecord {
    pub id: String,
    pub name: String,
    pub avatar_color: String,
    pub is_kids: bool,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressRecord {
    pub profile_id: String,
    pub media_key: String,
    pub position_seconds: f64,
    pub duration_seconds: f64,
    pub completed: bool,
    pub updated_at: i64,
    pub device_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncSnapshot {
    pub profile_id: String,
    pub watchlist_ids: Vec<String>,
    pub addon_urls: Vec<String>,
    pub progress: Vec<ProgressRecord>,
    pub updated_at: i64,
}

pub struct ArgusStore {
    conn: Mutex<Connection>,
}

fn now_epoch() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

impl ArgusStore {
    pub fn open(path: &str) -> Result<Self, rusqlite::Error> {
        let conn = Connection::open(path)?;
        conn.execute_batch(
            "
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
                device_id TEXT NOT NULL DEFAULT 'local',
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

            CREATE TABLE IF NOT EXISTS addons (
                profile_id TEXT NOT NULL,
                manifest_url TEXT NOT NULL,
                enabled INTEGER NOT NULL DEFAULT 1,
                sort_order INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (profile_id, manifest_url)
            );
            ",
        )?;

        let count: i64 = conn.query_row("SELECT COUNT(*) FROM profiles", [], |r| r.get(0))?;
        if count == 0 {
            conn.execute(
                "INSERT INTO profiles (id, name, avatar_color, is_kids, created_at) VALUES (?1, ?2, ?3, 0, ?4)",
                params!["default", "Primary", "#EAB06B", now_epoch()],
            )?;
        }

        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub fn upsert_progress(
        &self,
        profile_id: &str,
        media_key: &str,
        position_seconds: f64,
        duration_seconds: f64,
        device_id: &str,
    ) -> Result<(), rusqlite::Error> {
        let completed = duration_seconds > 60.0 && (position_seconds / duration_seconds) >= 0.90;
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "
            INSERT INTO watch_progress (profile_id, media_key, position_seconds, duration_seconds, completed, updated_at, device_id)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
            ON CONFLICT(profile_id, media_key) DO UPDATE SET
                position_seconds = excluded.position_seconds,
                duration_seconds = excluded.duration_seconds,
                completed = excluded.completed,
                updated_at = excluded.updated_at,
                device_id = excluded.device_id
            WHERE excluded.updated_at >= watch_progress.updated_at
            ",
            params![
                profile_id,
                media_key,
                position_seconds,
                duration_seconds,
                if completed { 1 } else { 0 },
                now_epoch(),
                device_id
            ],
        )?;
        Ok(())
    }

    pub fn get_progress(&self, profile_id: &str, media_key: &str) -> Result<Option<ProgressRecord>, rusqlite::Error> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT profile_id, media_key, position_seconds, duration_seconds, completed, updated_at, device_id
             FROM watch_progress WHERE profile_id = ?1 AND media_key = ?2",
        )?;
        let mut rows = stmt.query(params![profile_id, media_key])?;
        if let Some(row) = rows.next()? {
            Ok(Some(ProgressRecord {
                profile_id: row.get(0)?,
                media_key: row.get(1)?,
                position_seconds: row.get(2)?,
                duration_seconds: row.get(3)?,
                completed: row.get::<_, i64>(4)? != 0,
                updated_at: row.get(5)?,
                device_id: row.get(6)?,
            }))
        } else {
            Ok(None)
        }
    }

    pub fn list_profiles(&self) -> Result<Vec<ProfileRecord>, rusqlite::Error> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, name, avatar_color, is_kids, created_at FROM profiles ORDER BY created_at ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(ProfileRecord {
                id: row.get(0)?,
                name: row.get(1)?,
                avatar_color: row.get(2)?,
                is_kids: row.get::<_, i64>(3)? != 0,
                created_at: row.get(4)?,
            })
        })?;
        rows.collect()
    }

    pub fn upsert_profile(&self, id: &str, name: &str, avatar_color: &str, is_kids: bool) -> Result<(), rusqlite::Error> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "
            INSERT INTO profiles (id, name, avatar_color, is_kids, created_at)
            VALUES (?1, ?2, ?3, ?4, ?5)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                avatar_color = excluded.avatar_color,
                is_kids = excluded.is_kids
            ",
            params![id, name, avatar_color, if is_kids { 1 } else { 0 }, now_epoch()],
        )?;
        Ok(())
    }

    pub fn export_sync(&self, profile_id: &str) -> Result<SyncSnapshot, rusqlite::Error> {
        let conn = self.conn.lock().unwrap();
        let mut wl_stmt = conn.prepare("SELECT media_key FROM watchlist WHERE profile_id = ?1")?;
        let watchlist_ids: Vec<String> = wl_stmt
            .query_map(params![profile_id], |r| r.get(0))?
            .collect::<Result<_, _>>()?;

        let mut ad_stmt = conn.prepare(
            "SELECT manifest_url FROM addons WHERE profile_id = ?1 AND enabled = 1 ORDER BY sort_order ASC",
        )?;
        let addon_urls: Vec<String> = ad_stmt
            .query_map(params![profile_id], |r| r.get(0))?
            .collect::<Result<_, _>>()?;

        let mut pr_stmt = conn.prepare(
            "SELECT profile_id, media_key, position_seconds, duration_seconds, completed, updated_at, device_id
             FROM watch_progress WHERE profile_id = ?1",
        )?;
        let progress: Vec<ProgressRecord> = pr_stmt
            .query_map(params![profile_id], |row| {
                Ok(ProgressRecord {
                    profile_id: row.get(0)?,
                    media_key: row.get(1)?,
                    position_seconds: row.get(2)?,
                    duration_seconds: row.get(3)?,
                    completed: row.get::<_, i64>(4)? != 0,
                    updated_at: row.get(5)?,
                    device_id: row.get(6)?,
                })
            })?
            .collect::<Result<_, _>>()?;

        Ok(SyncSnapshot {
            profile_id: profile_id.to_string(),
            watchlist_ids,
            addon_urls,
            progress,
            updated_at: now_epoch(),
        })
    }

    pub fn import_sync(&self, profile_id: &str, snap: &SyncSnapshot) -> Result<(), rusqlite::Error> {
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction()?;
        let ts = now_epoch();

        for id in &snap.watchlist_ids {
            tx.execute(
                "INSERT OR IGNORE INTO watchlist (profile_id, media_key, updated_at) VALUES (?1, ?2, ?3)",
                params![profile_id, id, ts],
            )?;
        }
        for (idx, url) in snap.addon_urls.iter().enumerate() {
            tx.execute(
                "INSERT OR IGNORE INTO addons (profile_id, manifest_url, enabled, sort_order) VALUES (?1, ?2, 1, ?3)",
                params![profile_id, url, idx as i64],
            )?;
        }
        for p in &snap.progress {
            tx.execute(
                "
                INSERT INTO watch_progress (profile_id, media_key, position_seconds, duration_seconds, completed, updated_at, device_id)
                VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                ON CONFLICT(profile_id, media_key) DO UPDATE SET
                    position_seconds = excluded.position_seconds,
                    duration_seconds = excluded.duration_seconds,
                    completed = excluded.completed,
                    updated_at = excluded.updated_at,
                    device_id = excluded.device_id
                WHERE excluded.updated_at > watch_progress.updated_at
                ",
                params![
                    profile_id,
                    p.media_key,
                    p.position_seconds,
                    p.duration_seconds,
                    if p.completed { 1 } else { 0 },
                    p.updated_at,
                    p.device_id
                ],
            )?;
        }
        tx.commit()?;
        Ok(())
    }
}
