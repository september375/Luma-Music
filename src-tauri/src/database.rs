use rusqlite::Connection;
use std::path::PathBuf;
pub type Result<T> = std::result::Result<T, String>;
pub struct Db(pub PathBuf);
impl Db {
    fn open(&self) -> rusqlite::Result<Connection> {
        let db = Connection::open(&self.0)?;
        db.execute_batch(
            "PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS library(id INTEGER PRIMARY KEY,data TEXT NOT NULL);
DROP TABLE IF EXISTS cache;",
        )?;
        Ok(db)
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
    fn migration_preserves_library() {
        let db = Db(std::env::temp_dir().join(format!("luma-{}.sqlite", std::process::id())));
        let data = r#"{"likes":["aud_abc"]}"#;
        db.state(Some(data.into())).unwrap();
        db.open()
            .unwrap()
            .execute_batch("CREATE TABLE cache(k TEXT);")
            .unwrap();
        assert_eq!(db.state(None).unwrap(), data);
        assert!(db.open().unwrap().prepare("SELECT * FROM cache").is_err());
        let _ = std::fs::remove_file(db.0);
    }
}

