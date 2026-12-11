use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptDefinition {
    pub schema_version: u32,
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    pub target: ScriptTarget,
    #[serde(default)]
    pub options: ScriptOptions,
    #[serde(default)]
    pub steps: Vec<ScriptStep>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptTarget {
    pub mode: String, // selected_devices | explicit_serials
    #[serde(default)]
    pub serials: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptOptions {
    #[serde(default = "default_on_error")]
    pub on_error: String, // stop | continue
    #[serde(default = "default_step_timeout")]
    pub step_timeout_ms: u64,
}

fn default_on_error() -> String { "stop".to_string() }
fn default_step_timeout() -> u64 { 30_000 }

impl Default for ScriptOptions {
    fn default() -> Self {
        Self { on_error: default_on_error(), step_timeout_ms: default_step_timeout() }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptCoord {
    pub space: String, // percent | px
    pub x: f64,
    pub y: f64,
    #[serde(default)]
    pub source_width: Option<u32>,
    #[serde(default)]
    pub source_height: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptStep {
    pub id: String,
    pub name: String,
    pub action: String,
    #[serde(default)]
    pub ms: Option<u64>,
    #[serde(default)]
    pub coord: Option<ScriptCoord>,
    #[serde(default)]
    pub coord2: Option<ScriptCoord>,
    #[serde(default)]
    pub duration_ms: Option<u32>,
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default)]
    pub key: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptStepResult {
    pub step_id: String,
    pub name: String,
    pub status: String, // pending|running|success|failed|skipped|cancelled
    #[serde(default)]
    pub message: Option<String>,
    #[serde(default)]
    pub started_at: Option<i64>,
    #[serde(default)]
    pub finished_at: Option<i64>,
    #[serde(default)]
    pub device_results: Option<Vec<crate::adb::commands::CommandResult>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptRunSnapshot {
    pub run_id: String,
    pub script_id: String,
    pub script_name: String,
    pub status: String, // running|success|failed|cancelled
    pub started_at: i64,
    #[serde(default)]
    pub finished_at: Option<i64>,
    #[serde(default)]
    pub message: Option<String>,
    pub steps: Vec<ScriptStepResult>,
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn validate_script(script: &ScriptDefinition) -> Result<(), String> {
    if script.schema_version != 1 {
        return Err(format!("unsupported schemaVersion: {}", script.schema_version));
    }
    if script.name.trim().is_empty() {
        return Err("script name is required".into());
    }
    if script.steps.is_empty() {
        return Err("script must have at least one step".into());
    }
    if script.steps.len() > 200 {
        return Err("too many steps (max 200)".into());
    }
    let mut ids = std::collections::HashSet::new();
    for s in &script.steps {
        if s.id.trim().is_empty() { return Err("step id is required".into()); }
        if !ids.insert(s.id.clone()) { return Err(format!("duplicate step id: {}", s.id)); }
        validate_step(s)?;
    }
    match script.target.mode.as_str() {
        "selected_devices" => {}
        "explicit_serials" => {
            if script.target.serials.is_empty() {
                return Err("explicit_serials target requires serials".into());
            }
        }
        other => return Err(format!("invalid target.mode: {}", other)),
    }
    match script.options.on_error.as_str() {
        "stop" | "continue" => {}
        other => return Err(format!("invalid options.onError: {}", other)),
    }
    if script.options.step_timeout_ms == 0 || script.options.step_timeout_ms > 300_000 {
        return Err("options.stepTimeoutMs must be 1..300000".into());
    }
    Ok(())
}

fn validate_coord(c: &ScriptCoord, name: &str) -> Result<(), String> {
    match c.space.as_str() {
        "percent" => {
            if !(0.0..=100.0).contains(&c.x) || !(0.0..=100.0).contains(&c.y) {
                return Err(format!("{} percent coords must be 0..100", name));
            }
        }
        "px" => {
            if c.x < 0.0 || c.y < 0.0 { return Err(format!("{} px coords must be >= 0", name)); }
            let sw = c.source_width.unwrap_or(0);
            let sh = c.source_height.unwrap_or(0);
            if sw == 0 || sh == 0 { return Err(format!("{} px coords require sourceWidth/sourceHeight", name)); }
        }
        other => return Err(format!("{} has invalid space: {}", name, other)),
    }
    Ok(())
}

fn validate_step(s: &ScriptStep) -> Result<(), String> {
    match s.action.as_str() {
        "wake" => {}
        "sleep" => {
            let ms = s.ms.ok_or("sleep step requires ms")?;
            if ms > 300_000 { return Err("sleep ms too large (max 300000)".into()); }
        }
        "tap" => {
            let c = s.coord.as_ref().ok_or("tap step requires coord")?;
            validate_coord(c, "tap.coord")?;
        }
        "swipe" => {
            let c1 = s.coord.as_ref().ok_or("swipe step requires coord")?;
            let c2 = s.coord2.as_ref().ok_or("swipe step requires coord2")?;
            validate_coord(c1, "swipe.coord")?;
            validate_coord(c2, "swipe.coord2")?;
            let dur = s.duration_ms.unwrap_or(300);
            if dur == 0 || dur > 10_000 { return Err("swipe durationMs must be 1..10000".into()); }
        }
        "text" => {
            let t = s.text.as_ref().ok_or("text step requires text")?;
            if t.is_empty() { return Err("text step text cannot be empty".into()); }
        }
        "keyevent" => {
            let k = s.key.as_ref().ok_or("keyevent step requires key")?;
            match k.as_str() {
                "home" | "back" | "recents" | "power" => {}
                other => return Err(format!("unsupported keyevent key: {}", other)),
            }
        }
        other => return Err(format!("unsupported action: {}", other)),
    }
    Ok(())
}
