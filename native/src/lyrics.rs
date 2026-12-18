use regex::Regex;
use std::{path::Path, sync::LazyLock};
static LINE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\[(\d+):(\d{1,2}(?:\.\d+)?)\]").unwrap());
static WORD: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"<(\d+):(\d{1,2}(?:\.\d+)?)>").unwrap());
static OFFSET: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\[offset:([+-]?\d+)\]").unwrap());
fn time(c: &regex::Captures) -> f32 {
    c[1].parse::<f32>().unwrap_or_default() * 60. + c[2].parse::<f32>().unwrap_or_default()
}
#[derive(Default, Debug)]
pub struct Line {
    pub start: f32,
    pub text: String,
    pub words: Vec<(f32, String)>,
    pub end: Option<f32>,
}
pub fn parse(s: &str) -> Vec<Line> {
    let mut lines = vec![];
    let offset = OFFSET
        .captures(s)
        .and_then(|c| c[1].parse::<f32>().ok())
        .unwrap_or(0.)
        / 1000.;
    for r in s.lines().take(4000) {
        let raw = LINE.replace_all(r, "");
        let text = WORD.replace_all(raw.trim(), "").trim().to_string();
        if text.is_empty() {
            continue;
        }
        let tags: Vec<_> = WORD.captures_iter(&raw).collect();
        let mut first = None;
        for cap in LINE.captures_iter(r) {
            let start = time(&cap) - offset;
            let shift = start - *first.get_or_insert(start) - offset;
            let mut words = vec![];
            let mut end = None;
            for (n, c) in tags.iter().enumerate() {
                let word = raw[c.get(0).unwrap().end()
                    ..tags
                        .get(n + 1)
                        .map(|c| c.get(0).unwrap().start())
                        .unwrap_or(raw.len())]
                    .trim();
                if word.is_empty() {
                    end = Some(time(c) + shift)
                } else {
                    words.push((time(c) + shift, word.to_owned()))
                }
            }
            lines.push(Line {
                start,
                text: text.clone(),
                words,
                end,
            });
            if lines.len() >= 4000 {
                break;
            }
        }
        if lines.len() >= 4000 {
            break;
        }
    }
    lines.sort_by(|a, b| a.start.total_cmp(&b.start));
    lines
}
impl Line {
    pub fn active(&self, t: f32, next: f32) -> (&str, f32, usize) {
        if !self.words.is_empty() {
            let Some(i) = self.words.partition_point(|w| w.0 <= t).checked_sub(1) else {
                return ("", 0., 0);
            };
            let (start, text) = &self.words[i];
            let end = self
                .words
                .get(i + 1)
                .map(|w| w.0)
                .or(self.end)
                .unwrap_or(next.min(start + 1.5));
            let mut cursor = 0;
            for (_, prev) in self.words.iter().take(i) {
                if let Some(n) = self.text[cursor..].find(prev.as_str()) {
                    cursor += n + prev.len()
                }
            }
            let offset = cursor + self.text[cursor..].find(text.as_str()).unwrap_or(0);
            return (
                text,
                ((t - start) / (end - start).max(0.01)).clamp(0., 1.),
                offset,
            );
        }
        let n = self.text.split_whitespace().count().max(1);
        let span = (next - self.start).min((n as f32 * 0.77).max(2.)).max(0.01);
        let f = (t - self.start) / span * n as f32;
        let idx = (f as usize).min(n - 1);
        let word = self.text.split_whitespace().nth(idx).unwrap_or("");
        let offset = if word.is_empty() {
            0
        } else {
            word.as_ptr() as usize - self.text.as_ptr() as usize
        };
        (word, (f - idx as f32).clamp(0., 1.), offset)
    }
}
pub async fn load(http: &reqwest::Client, t: &serde_json::Value) -> Vec<Line> {
    if let Some(path) = t["path"].as_str() {
        let file = Path::new(path).with_extension("lrc");
        if file.metadata().is_ok_and(|m| m.len() <= 500000) {
            return parse(&std::fs::read_to_string(file).unwrap_or_default());
        }
        return vec![];
    }
    let mut query = vec![
        ("track_name", t["title"].as_str().unwrap_or("")),
        ("artist_name", t["artist"].as_str().unwrap_or("")),
    ];
    let duration = t["duration"].as_u64().unwrap_or_default().to_string();
    if duration != "0" {
        query.push(("duration", &duration))
    }
    if let Some(a) = t["album"].as_str().filter(|a| !a.is_empty()) {
        query.push(("album_name", a))
    }
    let Ok(r) = http
        .get("https://lrclib.net/api/get")
        .query(&query)
        .send()
        .await
    else {
        return vec![];
    };
    if !r.status().is_success() || r.content_length().unwrap_or(0) > 1_000_000 {
        return vec![];
    }
    let Ok(v) = r.json::<serde_json::Value>().await else {
        return vec![];
    };
    parse(v["syncedLyrics"].as_str().unwrap_or_default())
}
#[test]
fn exact() {
    let l = parse("[00:04]<00:04>One <00:04.50>two<00:05>");
    assert_eq!(l[0].active(4.75, 6.), ("two", 0.5, 4));
}
#[test]
fn estimate() {
    let l = parse("[00:02]Here we go");
    assert_eq!(l[0].active(3.9, 4.).0, "go");
}

#[test]
fn repeated_words() {
    let l = parse("[00:01]<00:01>go <00:02>go <00:03>go");
    assert_eq!(l[0].active(3.1, 4.).2, 6);
}
