fn main() {
    println!("cargo:rerun-if-env-changed=YOUTUBE_API_KEY");
    tauri_build::build()
}
