use std::fs;
use std::path::PathBuf;

use super::model::{validate_script, ScriptDefinition};

fn scripts_dir() -> PathBuf {
    let mut p = dirs_next::home_dir().unwrap_or_else(|| PathBuf::from("."));
    p.push(".phone_control");
    p.push("scripts");
    let _ = fs::create_dir_all(&p);
    p
}

fn script_path(id: &str) -> PathBuf {
    // sanitize id to filename-safe chars
    let safe: String = id.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' }).collect();
    scripts_dir().join(format!("{}.json", safe))
}

pub fn list_scripts() -> Result<Vec<ScriptDefinition>, String> {
    let dir = scripts_dir();
    let mut out = Vec::new();
    let entries = fs::read_dir(&dir).map_err(|e| e.to_string())?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) != Some("json") { continue; }
        let text = match fs::read_to_string(&path) { Ok(t) => t, Err(_) => continue };
        match serde_json::from_str::<ScriptDefinition>(&text) {
            Ok(mut s) => {
                if s.id.trim().is_empty() {
                    if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
                        s.id = stem.to_string();
                    }
                }
                out.push(s);
            }
            Err(e) => {
                eprintln!("[SCRIPTS] skip invalid {}: {}", path.display(), e);
            }
        }
    }
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(out)
}

pub fn get_script(id: &str) -> Result<ScriptDefinition, String> {
    let path = script_path(id);
    let text = fs::read_to_string(&path).map_err(|e| format!("read script failed: {}", e))?;
    let mut s: ScriptDefinition = serde_json::from_str(&text).map_err(|e| format!("parse script failed: {}", e))?;
    if s.id.trim().is_empty() { s.id = id.to_string(); }
    Ok(s)
}

pub fn save_script(mut script: ScriptDefinition) -> Result<ScriptDefinition, String> {
    if script.id.trim().is_empty() {
        script.id = format!("script_{}", uuid::Uuid::new_v4());
    }
    validate_script(&script)?;
    let path = script_path(&script.id);
    let text = serde_json::to_string_pretty(&script).map_err(|e| e.to_string())?;
    // atomic-ish write: write tmp then rename
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, text).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    Ok(script)
}

pub fn delete_script(id: &str) -> Result<(), String> {
    let path = script_path(id);
    if path.exists() {
        fs::remove_file(&path).map_err(|e| e.to_string())?;
    }
    Ok(())
}
