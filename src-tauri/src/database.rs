use rusqlite::{params, Connection};
use std::{
    path::PathBuf,
    time::{SystemTime, UNIX_EPOCH},
};
pub type Result<T> = std::result::Result<T, String>;
fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}
pub struct Db(pub PathBuf);
impl Db {
    fn open(&self) -> rusqlite::Result<Connection> {
        let db = Connection::open(&self.0)?;
        db.execute_batch(
            "PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS library(id INTEGER PRIMARY KEY,data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS cache(k TEXT PRIMARY KEY,v BLOB NOT NULL,expires INTEGER,used INTEGER);",
        )?;
        Ok(db)
    }
    pub fn get(&self, k: &str) -> Option<Vec<u8>> {
        let db = self.open().ok()?;
        let value = db
            .query_row(
                "SELECT v FROM cache WHERE k=? AND expires>?",
                params![k, now()],
                |r| r.get(0),
            )
            .ok()?;
        let _ = db.execute(
            "UPDATE cache SET used=? WHERE k=? AND used<?",
            params![now(), k, now() - 120],
        );
        Some(value)
    }
    pub fn put(&self, k: &str, v: &[u8], ttl: i64, limit: u32) {
        if let Ok(db) = self.open() {
            let _ = db.execute(
                "INSERT OR REPLACE INTO cache VALUES(?,?,?,?)",
                params![k, v, now() + ttl, now()],
            );
            let budget = i64::from(limit.clamp(8, 512)) * 1048576;
            let _ = db.execute("DELETE FROM cache WHERE expires<=?", [now()]);
            // SQLite can count BLOB lengths without reading each image.
            let total = db.query_row("SELECT coalesce(sum(length(v)),0) FROM cache", [], |r| {
                r.get::<_, i64>(0)
            });
            if total.is_ok_and(|n| n > budget) {
                let _ = db.execute(
                    "DELETE FROM cache WHERE k IN (SELECT k FROM
                    (SELECT k,sum(length(v)) OVER(ORDER BY used DESC,rowid DESC) n FROM cache)
                    WHERE n>?)",
                    [budget * 95 / 100],
                );
            }
        }
    }
    pub fn clear(&self) -> Result<()> {
        self.open()
            .and_then(|db| db.execute_batch("DELETE FROM cache; VACUUM;"))
            .map_err(|_| "Cannot clear cache".into())
    }
    pub fn state(&self, data: Option<String>) -> Result<String> {
        let db = self.open().map_err(|_| "Cannot open library database")?;
        if let Some(s) = data {
            if s.len() > 32 * 1024 * 1024
                || !serde_json::from_str::<serde_json::Value>(&s).is_ok_and(|v| v.is_object())
            {
                return Err("Invalid or oversized library".into());
            }
            db.execute("INSERT OR REPLACE INTO library VALUES(1,?)", [s])
                .map_err(|_| "Could not save. Check free space.")?;
            return Ok(String::new());
        }
        db.query_row(
            "SELECT coalesce((SELECT data FROM library WHERE id=1),'{}')",
            [],
            |r| r.get(0),
        )
        .map_err(|_| "Cannot read library".into())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn isolation() {
        let db = Db(std::env::temp_dir().join(format!("luma-{}.sqlite", std::process::id())));
        db.state(Some("{}".into())).unwrap();
        db.put("a", b"ab", 20, 8);
        assert!(db.get("a").is_some());
        db.clear().unwrap();
        assert!(db.get("a").is_none());
        assert_eq!(db.state(None).unwrap(), "{}");
        let _ = std::fs::remove_file(db.0);
    }
}
