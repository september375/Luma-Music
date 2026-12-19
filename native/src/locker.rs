use super::*;
use ring::{
    aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM},
    pbkdf2,
    rand::{SecureRandom, SystemRandom},
};
fn key(password: &str, salt: &[u8]) -> Result<LessSafeKey, ()> {
    let mut material = [0u8; 32];
    pbkdf2::derive(
        pbkdf2::PBKDF2_HMAC_SHA256,
        std::num::NonZeroU32::new(600000).unwrap(),
        salt,
        password.as_bytes(),
        &mut material,
    );
    let k = UnboundKey::new(&AES_256_GCM, &material).map_err(|_| ())?;
    Ok(LessSafeKey::new(k))
}
fn seal(password: &str, data: &Value) -> Result<Value, ()> {
    let mut salt = [0; 16];
    let mut iv = [0; 12];
    let rng = SystemRandom::new();
    rng.fill(&mut salt).map_err(|_| ())?;
    rng.fill(&mut iv).map_err(|_| ())?;
    let mut buf = serde_json::to_vec(data).map_err(|_| ())?;
    key(password, &salt)?
        .seal_in_place_append_tag(Nonce::assume_unique_for_key(iv), Aad::empty(), &mut buf)
        .map_err(|_| ())?;
    Ok(json!([salt, iv, buf]))
}
fn open(password: &str, data: &Value) -> Result<Value, ()> {
    let salt: [u8; 16] = serde_json::from_value(data[0].clone()).map_err(|_| ())?;
    let iv: [u8; 12] = serde_json::from_value(data[1].clone()).map_err(|_| ())?;
    let mut buf: Vec<u8> = serde_json::from_value(data[2].clone()).map_err(|_| ())?;
    let plain = key(password, &salt)?
        .open_in_place(Nonce::assume_unique_for_key(iv), Aad::empty(), &mut buf)
        .map_err(|_| ())?;
    serde_json::from_slice(plain).map_err(|_| ())
}
impl State {
    pub fn lock_actions(&mut self, p: &Player, k: &str) -> bool {
        if k == "Locker" {
            let mut items = vec![];
            for (i, _) in self.room["sealed"]
                .as_array()
                .into_iter()
                .flatten()
                .enumerate()
            {
                items.push(json!({"kind":"Action","id":format!("decrypt/{i}"),"title":format!("Protected list {}",i+1),"artist":"Restore"}))
            }
            if let Some(lists) = self.room["lists"].as_object() {
                for name in lists.keys() {
                    items.push(json!({"kind":"Action","id":format!("encrypt/{name}"),"title":name,"artist":"Lock playlist"}))
                }
            }
            self.display(p, "Luma Vault", items);
            p.set_status("Locks playlist membership only. Tracks and history stay visible.".into());
            return true;
        }
        if k.starts_with("encrypt/") || k.starts_with("decrypt/") {
            p.set_operation(k.into());
            p.set_locking(k.starts_with("encrypt/"));
            p.set_secret("".into());
            p.set_again("".into());
            return true;
        }
        if !matches!(k, "FinishVault" | "CancelVault") {
            return false;
        }
        let op = p.get_operation().to_string();
        let secret = p.get_secret();
        let ok = secret == p.get_again();
        p.set_operation("".into());
        p.set_secret("".into());
        p.set_again("".into());
        if k == "CancelVault" {
            return true;
        }
        let mut message = "Incorrect password or damaged playlist";
        if let Some(name) = op.strip_prefix("encrypt/") {
            if secret.chars().count() < 10 || !ok {
                p.set_status("Enter a matching password of at least ten characters".into());
                return true;
            }
            if self.room["lists"][name].is_array() {
                if let Ok(data) = seal(&secret, &json!([name, self.room["lists"][name]])) {
                    if !self.room["sealed"].is_array() {
                        self.room["sealed"] = json!([])
                    }
                    self.room["sealed"].as_array_mut().unwrap().push(data);
                    for key in ["lists", "versions"] {
                        if let Some(m) = self.room[key].as_object_mut() {
                            m.remove(name);
                        }
                    }
                    p.set_input("".into());
                    message = "Locked. Keep your password safe."
                }
            }
        } else if let Some(i) = op
            .strip_prefix("decrypt/")
            .and_then(|s| s.parse::<usize>().ok())
        {
            if let Ok(data) = open(&secret, &self.room["sealed"][i]) {
                if let Some(name) = data[0].as_str() {
                    let mut target = name.to_string();
                    while !self.room["lists"][&target].is_null() {
                        target.push_str(" (restored)")
                    }
                    self.room["lists"][target] = data[1].clone();
                    self.room["sealed"].as_array_mut().unwrap().remove(i);
                    message = "Restored in My playlists";
                }
            }
        }
        self.save();
        self.lock_actions(p, "Locker");
        p.set_status(message.into());
        true
    }
}
#[test]
fn round_trip() {
    let value = json!(["Private", ["song"]]);
    let blob = seal("test passphrase", &value).unwrap();
    assert!(open("different", &blob).is_err());
    assert_eq!(open("test passphrase", &blob).unwrap(), value);
}
