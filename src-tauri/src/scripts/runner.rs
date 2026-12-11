use std::sync::Arc;
use std::time::Duration;

use tauri::{AppHandle, Emitter};
use tokio_util::sync::CancellationToken;

use crate::adb::commands::{self, CommandResult};
use crate::state::AppState;

use super::model::{now_ms, ScriptCoord, ScriptDefinition, ScriptRunSnapshot, ScriptStep, ScriptStepResult};

#[derive(Clone)]
pub struct RunHandle {
    pub cancel: CancellationToken,
}

#[derive(Clone, Debug)]
pub struct DeviceTarget {
    pub serial: String,
    pub width: u32,
    pub height: u32,
    pub server_host: String,
    pub server_port: u16,
}

fn emit_snapshot(app: &AppHandle, snapshot: &ScriptRunSnapshot) {
    let _ = app.emit("script-run-updated", snapshot.clone());
}

fn key_to_code(key: &str) -> Option<u32> {
    match key {
        "home" => Some(3),
        "back" => Some(4),
        "recents" => Some(187),
        "power" => Some(26),
        _ => None,
    }
}

fn resolve_coord(c: &ScriptCoord, device_w: u32, device_h: u32) -> (f64, f64, u32, u32) {
    match c.space.as_str() {
        "percent" => {
            let x = (c.x / 100.0) * device_w as f64;
            let y = (c.y / 100.0) * device_h as f64;
            (x, y, device_w, device_h)
        }
        "px" => {
            let sw = c.source_width.unwrap_or(device_w);
            let sh = c.source_height.unwrap_or(device_h);
            (c.x, c.y, sw, sh)
        }
        _ => (c.x, c.y, device_w, device_h),
    }
}

async fn run_sleep(ms: u64, cancel: &CancellationToken) -> Result<(), String> {
    tokio::select! {
        _ = cancel.cancelled() => Err("cancelled".into()),
        _ = tokio::time::sleep(Duration::from_millis(ms)) => Ok(()),
    }
}

async fn run_step_on_devices(
    script: &ScriptDefinition,
    step: &ScriptStep,
    devices: &[DeviceTarget],
    state: &Arc<AppState>,
    cancel: &CancellationToken,
) -> Result<Vec<CommandResult>, String> {
    if cancel.is_cancelled() { return Err("cancelled".into()); }
    let timeout = Duration::from_millis(script.options.step_timeout_ms.max(1));

    match step.action.as_str() {
        "sleep" => {
            run_sleep(step.ms.unwrap_or(0), cancel).await?;
            Ok(Vec::new())
        }
        "wake" => {
            let mut results = Vec::new();
            for d in devices {
                if cancel.is_cancelled() { return Err("cancelled".into()); }
                let host = d.server_host.clone();
                let port = d.server_port;
                let serial = d.serial.clone();
                let _permit = state.adb_semaphore.clone().acquire_owned().await.map_err(|e| e.to_string())?;
                let res = tokio::time::timeout(timeout, tokio::task::spawn_blocking(move || {
                    commands::wake_up_device(&host, port, &serial)
                })).await.map_err(|_| "step timeout".to_string())?
                  .map_err(|e| e.to_string())?;
                results.push(res);
            }
            Ok(results)
        }
        "tap" => {
            let coord = step.coord.clone().ok_or("tap missing coord")?;
            let mut results = Vec::new();
            for d in devices {
                if cancel.is_cancelled() { return Err("cancelled".into()); }
                let (x, y, sw, sh) = resolve_coord(&coord, d.width, d.height);
                let host = d.server_host.clone(); let port = d.server_port; let serial = d.serial.clone();
                let tw = d.width; let th = d.height;
                let _permit = state.adb_semaphore.clone().acquire_owned().await.map_err(|e| e.to_string())?;
                let res = tokio::time::timeout(timeout, tokio::task::spawn_blocking(move || {
                    commands::tap(&host, port, &serial, x, y, sw, sh, tw, th)
                })).await.map_err(|_| "step timeout".to_string())?
                  .map_err(|e| e.to_string())?;
                results.push(res);
            }
            Ok(results)
        }
        "swipe" => {
            let c1 = step.coord.clone().ok_or("swipe missing coord")?;
            let c2 = step.coord2.clone().ok_or("swipe missing coord2")?;
            let duration_ms = step.duration_ms.unwrap_or(300);
            let mut results = Vec::new();
            for d in devices {
                if cancel.is_cancelled() { return Err("cancelled".into()); }
                let (x1, y1, sw, sh) = resolve_coord(&c1, d.width, d.height);
                let (x2, y2, _, _) = resolve_coord(&c2, d.width, d.height);
                let host = d.server_host.clone(); let port = d.server_port; let serial = d.serial.clone();
                let tw = d.width; let th = d.height;
                let _permit = state.adb_semaphore.clone().acquire_owned().await.map_err(|e| e.to_string())?;
                let res = tokio::time::timeout(timeout, tokio::task::spawn_blocking(move || {
                    commands::swipe(&host, port, &serial, x1, y1, x2, y2, duration_ms, sw, sh, tw, th)
                })).await.map_err(|_| "step timeout".to_string())?
                  .map_err(|e| e.to_string())?;
                results.push(res);
            }
            Ok(results)
        }
        "text" => {
            let text = step.text.clone().ok_or("text missing")?;
            let mut results = Vec::new();
            for d in devices {
                if cancel.is_cancelled() { return Err("cancelled".into()); }
                let host = d.server_host.clone(); let port = d.server_port; let serial = d.serial.clone();
                let text = text.clone();
                let _permit = state.adb_semaphore.clone().acquire_owned().await.map_err(|e| e.to_string())?;
                let res = tokio::time::timeout(timeout, tokio::task::spawn_blocking(move || {
                    commands::send_text(&host, port, &serial, &text)
                })).await.map_err(|_| "step timeout".to_string())?
                  .map_err(|e| e.to_string())?;
                results.push(res);
            }
            Ok(results)
        }
        "keyevent" => {
            let key = step.key.clone().ok_or("keyevent missing key")?;
            let code = key_to_code(&key).ok_or("unsupported key")?;
            let mut results = Vec::new();
            for d in devices {
                if cancel.is_cancelled() { return Err("cancelled".into()); }
                let host = d.server_host.clone(); let port = d.server_port; let serial = d.serial.clone();
                let _permit = state.adb_semaphore.clone().acquire_owned().await.map_err(|e| e.to_string())?;
                let res = tokio::time::timeout(timeout, tokio::task::spawn_blocking(move || {
                    commands::keyevent(&host, port, &serial, code)
                })).await.map_err(|_| "step timeout".to_string())?
                  .map_err(|e| e.to_string())?;
                results.push(res);
            }
            Ok(results)
        }
        other => Err(format!("unsupported action: {}", other)),
    }
}

pub async fn run_script(
    app: AppHandle,
    state: Arc<AppState>,
    run_id: String,
    script: ScriptDefinition,
    devices: Vec<DeviceTarget>,
    cancel: CancellationToken,
) {
    let started_at = now_ms();
    let mut steps: Vec<ScriptStepResult> = script.steps.iter().map(|s| ScriptStepResult {
        step_id: s.id.clone(),
        name: s.name.clone(),
        status: "pending".into(),
        message: None,
        started_at: None,
        finished_at: None,
        device_results: None,
    }).collect();

    let mut snapshot = ScriptRunSnapshot {
        run_id: run_id.clone(),
        script_id: script.id.clone(),
        script_name: script.name.clone(),
        status: "running".into(),
        started_at,
        finished_at: None,
        message: None,
        steps: steps.clone(),
    };
    emit_snapshot(&app, &snapshot);

    let mut overall_failed = false;
    let mut cancelled = false;

    for (idx, step) in script.steps.iter().enumerate() {
        if cancel.is_cancelled() {
            cancelled = true;
            for s in steps.iter_mut().skip(idx) {
                if s.status == "pending" { s.status = "cancelled".into(); s.finished_at = Some(now_ms()); }
            }
            break;
        }

        steps[idx].status = "running".into();
        steps[idx].started_at = Some(now_ms());
        snapshot.steps = steps.clone();
        emit_snapshot(&app, &snapshot);

        let result = run_step_on_devices(&script, step, &devices, &state, &cancel).await;
        steps[idx].finished_at = Some(now_ms());

        match result {
            Ok(device_results) => {
                let failed = device_results.iter().any(|r| !r.success);
                if failed {
                    steps[idx].status = "failed".into();
                    let fail_count = device_results.iter().filter(|r| !r.success).count();
                    steps[idx].message = Some(format!("{} device(s) failed", fail_count));
                    steps[idx].device_results = if device_results.is_empty() { None } else { Some(device_results) };
                    overall_failed = true;
                    if script.options.on_error == "stop" {
                        for s in steps.iter_mut().skip(idx + 1) { s.status = "skipped".into(); s.finished_at = Some(now_ms()); }
                        snapshot.steps = steps.clone();
                        snapshot.status = "failed".into();
                        snapshot.finished_at = Some(now_ms());
                        snapshot.message = Some("stopped on error".into());
                        emit_snapshot(&app, &snapshot);
                        let mut runs = state.script_runs.lock().await;
                        runs.remove(&run_id);
                        return;
                    }
                } else {
                    steps[idx].status = "success".into();
                    if !device_results.is_empty() {
                        let ok = device_results.iter().filter(|r| r.success).count();
                        steps[idx].message = Some(format!("{} device(s) ok", ok));
                        steps[idx].device_results = Some(device_results);
                    }
                }
            }
            Err(e) => {
                if e == "cancelled" {
                    cancelled = true;
                    steps[idx].status = "cancelled".into();
                    steps[idx].message = Some("cancelled".into());
                    for s in steps.iter_mut().skip(idx + 1) { s.status = "cancelled".into(); s.finished_at = Some(now_ms()); }
                    break;
                } else {
                    steps[idx].status = "failed".into();
                    steps[idx].message = Some(e.clone());
                    overall_failed = true;
                    if script.options.on_error == "stop" {
                        for s in steps.iter_mut().skip(idx + 1) { s.status = "skipped".into(); s.finished_at = Some(now_ms()); }
                        snapshot.steps = steps.clone();
                        snapshot.status = "failed".into();
                        snapshot.finished_at = Some(now_ms());
                        snapshot.message = Some("stopped on error".into());
                        emit_snapshot(&app, &snapshot);
                        let mut runs = state.script_runs.lock().await;
                        runs.remove(&run_id);
                        return;
                    }
                }
            }
        }

        snapshot.steps = steps.clone();
        emit_snapshot(&app, &snapshot);
    }

    snapshot.steps = steps;
    snapshot.finished_at = Some(now_ms());
    if cancelled {
        snapshot.status = "cancelled".into();
        snapshot.message = Some("cancelled".into());
    } else if overall_failed {
        snapshot.status = "failed".into();
        snapshot.message = Some("completed with failures".into());
    } else {
        snapshot.status = "success".into();
        snapshot.message = Some("completed".into());
    }
    emit_snapshot(&app, &snapshot);

    let mut runs = state.script_runs.lock().await;
    runs.remove(&run_id);
}
