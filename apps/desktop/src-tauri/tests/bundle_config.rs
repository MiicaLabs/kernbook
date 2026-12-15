//! The bundle configuration: macOS stays as shipped, and the Linux overlay only adds Linux targets.

use serde_json::Value;
use std::path::Path;

fn load(name: &str) -> Result<Value, String> {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join(name);
    let text = std::fs::read_to_string(&path).map_err(|e| format!("{}: {e}", path.display()))?;
    serde_json::from_str(&text).map_err(|e| format!("{name}: {e}"))
}

fn strings(value: &Value) -> Vec<&str> {
    value
        .as_array()
        .map(|a| a.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default()
}

#[test]
fn the_base_config_still_targets_macos_only() -> Result<(), String> {
    let base = load("tauri.conf.json")?;
    assert_eq!(strings(&base["bundle"]["targets"]), ["dmg", "app"]);
    assert!(base["bundle"]["macOS"].is_object());
    let csp = base["app"]["security"]["csp"].as_str().unwrap_or_default();
    assert!(csp.contains("script-src 'self';"), "{csp}");
    Ok(())
}

#[test]
fn the_linux_overlay_bundles_deb_and_appimage_with_runtime_dependencies() -> Result<(), String> {
    let linux = load("tauri.linux.conf.json")?;
    let bundle = &linux["bundle"];
    assert_eq!(strings(&bundle["targets"]), ["deb", "appimage"]);
    assert!(bundle["category"].as_str().is_some_and(|c| !c.is_empty()));
    let deb = &bundle["linux"]["deb"];
    let depends = strings(&deb["depends"]);
    for needed in ["libwebkit2gtk-4.1-0", "libgtk-3-0", "procps"] {
        assert!(
            depends.contains(&needed),
            "{needed} missing from {depends:?}"
        );
    }
    assert!(strings(&deb["recommends"]).contains(&"gnome-keyring"));
    // The overlay carries no macOS-only window keys, and must not loosen the base CSP.
    let window = &linux["app"]["windows"][0];
    assert!(window.get("titleBarStyle").is_none() && window.get("trafficLightPosition").is_none());
    assert!(linux["app"].get("security").is_none());
    Ok(())
}

#[test]
fn every_configured_icon_exists() -> Result<(), String> {
    let base = load("tauri.conf.json")?;
    for icon in strings(&base["bundle"]["icon"]) {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join(icon);
        assert!(path.is_file(), "{icon} is missing");
    }
    Ok(())
}
