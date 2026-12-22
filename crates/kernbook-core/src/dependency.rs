//! Unified notebook dependencies: Rust crates, Python packages, JavaScript/TypeScript packages and Go modules.

use serde::{Deserialize, Serialize};

use crate::CrateDependency;

fn default_true() -> bool {
    true
}

/// The language a dependency belongs to. `js` and `ts` share the JavaScript package ecosystem.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DependencyLanguage {
    Rust,
    Python,
    #[serde(alias = "javascript")]
    Js,
    #[serde(alias = "typescript")]
    Ts,
    Go,
}

impl DependencyLanguage {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Rust => "rust",
            Self::Python => "python",
            Self::Js => "js",
            Self::Ts => "ts",
            Self::Go => "go",
        }
    }
}

/// One notebook dependency, saved in the Markdown frontmatter under `kernbook.dependencies`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Dependency {
    pub language: DependencyLanguage,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub version: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub features: Vec<String>,
    #[serde(default = "default_true")]
    pub default_features: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub extras: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub registry: Option<String>,
    /// Go module path. For Go dependencies it may stand in for `name`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub module: Option<String>,
}

fn valid_rust_name(name: &str) -> bool {
    let mut chars = name.chars();
    chars
        .next()
        .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

fn valid_python_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 128
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
        && name
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_alphanumeric())
        && name
            .chars()
            .last()
            .is_some_and(|c| c.is_ascii_alphanumeric())
}

fn valid_js_name(name: &str) -> bool {
    if name.is_empty() || name.len() > 214 || name.starts_with('.') || name.contains("..") {
        return false;
    }
    let rest = name.strip_prefix('@').unwrap_or(name);
    !rest.is_empty()
        && !rest.ends_with('/')
        && rest
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "._-/".contains(c))
        && rest
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_alphanumeric())
}

fn valid_go_module(module: &str) -> bool {
    !module.is_empty()
        && module.len() <= 256
        && !module.starts_with('/')
        && !module.contains("..")
        && module
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_alphanumeric())
        && module
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "./-_~".contains(c))
}

fn valid_version(version: &str) -> bool {
    !version.is_empty()
        && version.len() <= 128
        && version
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || ".*^~<>=,+- ".contains(c))
}

fn valid_python_version(version: &str) -> bool {
    version.is_empty()
        || (version.len() <= 128
            && version
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || ".*^~<>=,!+- ".contains(c)))
}

fn valid_js_version(version: &str) -> bool {
    version.is_empty()
        || (version.len() <= 128
            && version
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || ".*^~<>=|+ -".contains(c)))
}

fn valid_go_version(version: &str) -> bool {
    version.is_empty()
        || version == "latest"
        || (version.starts_with('v')
            && version.len() <= 64
            && version
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || ".-+".contains(c)))
}

fn valid_extra(extra: &str) -> bool {
    !extra.is_empty()
        && extra.len() <= 64
        && extra
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "_-.".contains(c))
}

fn valid_feature(feature: &str) -> bool {
    !feature.is_empty()
        && feature
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "_-/".contains(c))
}

/// The registry must be HTTPS, or plaintext HTTP only on the machine itself (a local registry).
fn valid_registry(registry: &str) -> bool {
    if registry.len() > 256
        || registry
            .chars()
            .any(|c| c.is_control() || c.is_whitespace() || "\"'\\`".contains(c))
    {
        return false;
    }
    if registry.starts_with("https://") {
        return true;
    }
    let Some(rest) = registry.strip_prefix("http://") else {
        return false;
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.contains('@') {
        return false;
    }
    let host = if let Some(bracketed) = authority.strip_prefix('[') {
        bracketed.split(']').next().unwrap_or("")
    } else {
        authority.split(':').next().unwrap_or("")
    };
    host.eq_ignore_ascii_case("localhost")
        || host == "127.0.0.1"
        || host.eq_ignore_ascii_case("::1")
}

impl Dependency {
    /// The package name, or the module path for Go dependencies.
    pub fn effective_name(&self) -> &str {
        match self.language {
            DependencyLanguage::Go => self
                .module
                .as_deref()
                .filter(|module| !module.is_empty())
                .unwrap_or(&self.name),
            _ => &self.name,
        }
    }

    /// Refuses anything that could break a manifest, a command argument or a `:dep` line.
    pub fn validate(&self) -> Result<(), String> {
        let name = self.effective_name();
        match self.language {
            DependencyLanguage::Rust => {
                if !valid_rust_name(name) {
                    return Err(format!("invalid crate name: {name:?}"));
                }
                if !valid_version(&self.version) {
                    return Err(format!("invalid version for {name}: {:?}", self.version));
                }
                if let Some(bad) = self.features.iter().find(|f| !valid_feature(f)) {
                    return Err(format!("invalid feature for {name}: {bad:?}"));
                }
            }
            DependencyLanguage::Python => {
                if !valid_python_name(name) {
                    return Err(format!("invalid Python package name: {name:?}"));
                }
                if !valid_python_version(&self.version) {
                    return Err(format!("invalid version for {name}: {:?}", self.version));
                }
                if let Some(bad) = self.extras.iter().find(|e| !valid_extra(e)) {
                    return Err(format!("invalid extra for {name}: {bad:?}"));
                }
            }
            DependencyLanguage::Js | DependencyLanguage::Ts => {
                if !valid_js_name(name) {
                    return Err(format!("invalid package name: {name:?}"));
                }
                if !valid_js_version(&self.version) {
                    return Err(format!("invalid version for {name}: {:?}", self.version));
                }
                if let Some(registry) = &self.registry
                    && !valid_registry(registry)
                {
                    return Err(format!("invalid registry for {name}: {registry:?}"));
                }
            }
            DependencyLanguage::Go => {
                if !valid_go_module(name) {
                    return Err(format!("invalid Go module: {name:?}"));
                }
                if !valid_go_version(&self.version) {
                    return Err(format!("invalid version for {name}: {:?}", self.version));
                }
            }
        }
        Ok(())
    }

    /// The EvCxR `:dep` line for a Rust dependency.
    pub fn dep_line(&self) -> Result<String, String> {
        if self.language != DependencyLanguage::Rust {
            return Err("only Rust dependencies can be loaded into the Rust kernel".into());
        }
        self.validate()?;
        if self.features.is_empty() && self.default_features {
            return Ok(format!(":dep {} = \"{}\"", self.name, self.version));
        }
        let mut parts = vec![format!("version = \"{}\"", self.version)];
        if !self.default_features {
            parts.push("default-features = false".into());
        }
        if !self.features.is_empty() {
            let features = self
                .features
                .iter()
                .map(|f| format!("\"{f}\""))
                .collect::<Vec<_>>()
                .join(", ");
            parts.push(format!("features = [{features}]"));
        }
        Ok(format!(":dep {} = {{ {} }}", self.name, parts.join(", ")))
    }

    /// The `name = spec` line of a Cargo manifest `[dependencies]` section for a Rust dependency.
    pub fn cargo_manifest_line(&self) -> Result<String, String> {
        if self.language != DependencyLanguage::Rust {
            return Err("only Rust dependencies have a Cargo manifest line".into());
        }
        self.validate()?;
        if self.features.is_empty() && self.default_features {
            return Ok(format!("{} = \"{}\"", self.name, self.version));
        }
        let mut parts = vec![format!("version = \"{}\"", self.version)];
        if !self.default_features {
            parts.push("default-features = false".into());
        }
        if !self.features.is_empty() {
            let features = self
                .features
                .iter()
                .map(|f| format!("\"{f}\""))
                .collect::<Vec<_>>()
                .join(", ");
            parts.push(format!("features = [{features}]"));
        }
        Ok(format!("{} = {{ {} }}", self.name, parts.join(", ")))
    }

    /// Converts a Rust dependency to the legacy crate shape used by background cells.
    pub fn to_crate(&self) -> Result<CrateDependency, String> {
        if self.language != DependencyLanguage::Rust {
            return Err("only Rust dependencies have a crate form".into());
        }
        self.validate()?;
        Ok(CrateDependency {
            name: self.name.clone(),
            version: self.version.clone(),
            features: self.features.clone(),
        })
    }

    pub fn from_crate(crate_dep: &CrateDependency) -> Self {
        Self {
            language: DependencyLanguage::Rust,
            name: crate_dep.name.clone(),
            version: crate_dep.version.clone(),
            features: crate_dep.features.clone(),
            default_features: true,
            extras: Vec::new(),
            registry: None,
            module: None,
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    fn dep(language: DependencyLanguage, name: &str, version: &str) -> Dependency {
        Dependency {
            language,
            name: name.into(),
            version: version.into(),
            features: Vec::new(),
            default_features: true,
            extras: Vec::new(),
            registry: None,
            module: None,
        }
    }

    #[test]
    fn validates_each_language() {
        assert!(
            dep(DependencyLanguage::Rust, "serde", "1")
                .validate()
                .is_ok()
        );
        assert!(
            dep(DependencyLanguage::Rust, "serde\n[bin]", "1")
                .validate()
                .is_err()
        );
        assert!(
            dep(DependencyLanguage::Python, "requests", ">=2,<3")
                .validate()
                .is_ok()
        );
        assert!(
            dep(DependencyLanguage::Python, "bad pkg", "")
                .validate()
                .is_err()
        );
        assert!(
            dep(DependencyLanguage::Js, "@scope/pkg-name", "^1.2.3")
                .validate()
                .is_ok()
        );
        assert!(dep(DependencyLanguage::Ts, "zod", "3.x").validate().is_ok());
        assert!(
            dep(DependencyLanguage::Js, "../escape", "1")
                .validate()
                .is_err()
        );
        assert!(
            dep(DependencyLanguage::Go, "github.com/google/uuid", "v1.6.0")
                .validate()
                .is_ok()
        );
        assert!(
            dep(DependencyLanguage::Go, "github.com/google/uuid", "1.6.0")
                .validate()
                .is_err()
        );
    }

    #[test]
    fn a_go_module_can_stand_in_for_the_name() {
        let mut go = dep(DependencyLanguage::Go, "", "latest");
        go.module = Some("github.com/google/uuid".into());
        assert_eq!(go.effective_name(), "github.com/google/uuid");
        assert!(go.validate().is_ok());
    }

    #[test]
    fn rust_dep_lines_cover_features_and_default_features() {
        let mut rust = dep(DependencyLanguage::Rust, "serde", "1");
        assert_eq!(rust.dep_line().unwrap(), ":dep serde = \"1\"");
        rust.features = vec!["derive".into()];
        assert_eq!(
            rust.dep_line().unwrap(),
            ":dep serde = { version = \"1\", features = [\"derive\"] }"
        );
        rust.default_features = false;
        assert_eq!(
            rust.dep_line().unwrap(),
            ":dep serde = { version = \"1\", default-features = false, features = [\"derive\"] }"
        );
        let python = dep(DependencyLanguage::Python, "requests", "");
        assert!(python.dep_line().is_err());
    }

    #[test]
    fn cargo_manifest_lines_cover_features_and_default_features() {
        let mut rust = dep(DependencyLanguage::Rust, "serde", "1");
        assert_eq!(rust.cargo_manifest_line().unwrap(), "serde = \"1\"");
        rust.features = vec!["derive".into()];
        assert_eq!(
            rust.cargo_manifest_line().unwrap(),
            "serde = { version = \"1\", features = [\"derive\"] }"
        );
        rust.default_features = false;
        assert_eq!(
            rust.cargo_manifest_line().unwrap(),
            "serde = { version = \"1\", default-features = false, features = [\"derive\"] }"
        );
        let go = dep(DependencyLanguage::Go, "github.com/google/uuid", "v1.6.0");
        assert!(go.cargo_manifest_line().is_err());
    }

    #[test]
    fn registry_must_be_https_or_loopback_http() {
        let mut js = dep(DependencyLanguage::Js, "zod", "^3");
        for ok in [
            "https://registry.npmjs.org",
            "http://localhost:4873",
            "http://127.0.0.1:4873",
            "http://[::1]:4873",
        ] {
            js.registry = Some(ok.into());
            assert!(js.validate().is_ok(), "{ok}");
        }
        for bad in [
            "file:///etc/passwd",
            "https://registry.npmjs.org/\"",
            "http://registry.npmjs.org",
            "http://localhost.evil.com",
            "http://127.0.0.1@evil.com",
            "http://localhost@evil.com",
            "http://",
        ] {
            js.registry = Some(bad.into());
            assert!(js.validate().is_err(), "{bad}");
        }
    }

    #[test]
    fn legacy_crates_convert_with_default_features() {
        let krate = CrateDependency {
            name: "serde".into(),
            version: "1".into(),
            features: vec!["derive".into()],
        };
        let unified = Dependency::from_crate(&krate);
        assert_eq!(unified.language, DependencyLanguage::Rust);
        assert!(unified.default_features);
        assert_eq!(unified.to_crate().unwrap(), krate);
    }
}
