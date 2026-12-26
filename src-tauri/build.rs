use std::env;
use std::fs;
use std::io::{self, Write};
use std::path::PathBuf;

fn main() {
    println!("cargo:rerun-if-changed=tauri.conf.json");
    println!("cargo:rerun-if-changed=bg_assets");
    println!("cargo:rerun-if-changed=icons");
    embed_preset_images().expect("failed to embed preset background images");
    tauri_build::build();
}

fn embed_preset_images() -> io::Result<()> {
    let mut filenames = Vec::new();
    for entry in fs::read_dir("bg_assets")? {
        let entry = entry?;
        if entry.file_type()?.is_file() {
            let filename = entry.file_name().into_string().map_err(|name| {
                io::Error::new(
                    io::ErrorKind::InvalidData,
                    format!("preset image filename must be valid Unicode: {name:?}"),
                )
            })?;
            filenames.push(filename);
        }
    }
    filenames.sort_unstable();

    let out_dir = PathBuf::from(env::var_os("OUT_DIR").expect("Cargo must set OUT_DIR"));
    let mut manifest = fs::File::create(out_dir.join("preset_images.rs"))?;
    writeln!(manifest, "&[")?;
    for filename in filenames {
        writeln!(
            manifest,
            "    ({filename:?}, include_bytes!(concat!(env!(\"CARGO_MANIFEST_DIR\"), \"/bg_assets/\", {filename:?}))),"
        )?;
    }
    writeln!(manifest, "]")
}
