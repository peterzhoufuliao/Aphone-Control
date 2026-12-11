use super::model::{validate_script, ScriptCoord, ScriptDefinition, ScriptOptions, ScriptStep, ScriptTarget};

fn base_script() -> ScriptDefinition {
    ScriptDefinition {
        schema_version: 1,
        id: "s1".into(),
        name: "demo".into(),
        description: None,
        target: ScriptTarget { mode: "selected_devices".into(), serials: vec![] },
        options: ScriptOptions { on_error: "stop".into(), step_timeout_ms: 30000 },
        steps: vec![
            ScriptStep { id: "a".into(), name: "wake".into(), action: "wake".into(), ms: None, coord: None, coord2: None, duration_ms: None, text: None, key: None },
            ScriptStep { id: "b".into(), name: "sleep".into(), action: "sleep".into(), ms: Some(100), coord: None, coord2: None, duration_ms: None, text: None, key: None },
        ],
    }
}

#[test]
fn validates_ok_script() {
    let s = base_script();
    assert!(validate_script(&s).is_ok());
}

#[test]
fn rejects_duplicate_step_id() {
    let mut s = base_script();
    s.steps.push(ScriptStep { id: "a".into(), name: "dup".into(), action: "wake".into(), ms: None, coord: None, coord2: None, duration_ms: None, text: None, key: None });
    let err = validate_script(&s).unwrap_err();
    assert!(err.contains("duplicate"));
}

#[test]
fn rejects_bad_tap_coord() {
    let mut s = base_script();
    s.steps.push(ScriptStep {
        id: "c".into(), name: "tap".into(), action: "tap".into(), ms: None,
        coord: Some(ScriptCoord { space: "percent".into(), x: 120.0, y: 10.0, source_width: None, source_height: None }),
        coord2: None, duration_ms: None, text: None, key: None,
    });
    let err = validate_script(&s).unwrap_err();
    assert!(err.contains("percent"));
}

#[test]
fn rejects_unknown_action() {
    let mut s = base_script();
    s.steps.push(ScriptStep { id: "c".into(), name: "x".into(), action: "fly".into(), ms: None, coord: None, coord2: None, duration_ms: None, text: None, key: None });
    let err = validate_script(&s).unwrap_err();
    assert!(err.contains("unsupported action"));
}
