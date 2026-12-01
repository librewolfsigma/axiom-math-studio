//! Axiom Math Studio - native backend.
//!
//! The math engine itself runs in the webview for maximum interactivity;
//! the Rust side owns the native shell and reliable offline persistence:
//! workspaces are written as `.axm` (JSON) files into the user's Documents
//! folder, so they survive cache clears and can be shared between devices.

use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

/// Directory where Axiom stores its workspace files.
fn workspace_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let docs = app
        .path()
        .document_dir()
        .map_err(|e| format!("cannot resolve documents dir: {}", e))?;
    let dir = docs.join("Axiom");
    fs::create_dir_all(&dir).map_err(|e| format!("cannot create workspace dir: {}", e))?;
    Ok(dir)
}

fn sanitize_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' || c == ' ' { c } else { '_' })
        .collect();
    let trimmed = cleaned.trim().to_string();
    if trimmed.is_empty() {
        "workspace".to_string()
    } else {
        trimmed
    }
}

/// Save a workspace JSON payload as `<Documents>/Axiom/<name>.axm`.
/// Returns the absolute path written.
#[tauri::command]
fn save_workspace(app: AppHandle, name: String, contents: String) -> Result<String, String> {
    let dir = workspace_dir(&app)?;
    let safe = sanitize_name(&name);
    let path = dir.join(format!("{}.axm", safe));
    fs::write(&path, contents).map_err(|e| format!("write failed: {}", e))?;
    Ok(path.to_string_lossy().into_owned())
}

/// Load a workspace payload by name.
#[tauri::command]
fn load_workspace(app: AppHandle, name: String) -> Result<String, String> {
    let dir = workspace_dir(&app)?;
    let safe = sanitize_name(&name);
    let path = dir.join(format!("{}.axm", safe));
    fs::read_to_string(&path).map_err(|e| format!("read failed: {}", e))
}

/// List all saved workspaces (file stem names, sorted, newest first).
#[tauri::command]
fn list_workspaces(app: AppHandle) -> Result<Vec<String>, String> {
    let dir = workspace_dir(&app)?;
    let mut names: Vec<(std::time::SystemTime, String)> = Vec::new();
    let entries = fs::read_dir(&dir).map_err(|e| format!("read dir failed: {}", e))?;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.extension().and_then(|e| e.to_str()) == Some("axm") {
            if let Some(stem) = p.file_stem().and_then(|s| s.to_str()) {
                let mtime = entry
                    .metadata()
                    .and_then(|m| m.modified())
                    .unwrap_or(std::time::SystemTime::UNIX_EPOCH);
                names.push((mtime, stem.to_string()));
            }
        }
    }
    names.sort_by(|a, b| b.0.cmp(&a.0));
    Ok(names.into_iter().map(|(_, n)| n).collect())
}

/// Save raw binary data (e.g. exported PNG of the graph) to Documents/Axiom.
#[tauri::command]
fn export_file(app: AppHandle, name: String, base64_data: String) -> Result<String, String> {
    use std::io::Write;
    let dir = workspace_dir(&app)?;
    let safe = sanitize_name(&name);
    let path = dir.join(&safe);
    let decoded = base64_decode(&base64_data)?;
    let mut f = fs::File::create(&path).map_err(|e| format!("create failed: {}", e))?;
    f.write_all(&decoded).map_err(|e| format!("write failed: {}", e))?;
    Ok(path.to_string_lossy().into_owned())
}

/// Minimal standard base64 decoder (no external crate needed).
fn base64_decode(input: &str) -> Result<Vec<u8>, String> {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = Vec::new();
    let mut buf: u32 = 0;
    let mut bits: u32 = 0;
    for c in input.bytes() {
        if c == b'=' || c == b'\n' || c == b'\r' {
            continue;
        }
        let v = TABLE
            .iter()
            .position(|&t| t == c)
            .ok_or_else(|| "invalid base64".to_string())? as u32;
        buf = (buf << 6) | v;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xFF) as u8);
        }
    }
    Ok(out)
}

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            save_workspace,
            load_workspace,
            list_workspaces,
            export_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running Axiom");
}
