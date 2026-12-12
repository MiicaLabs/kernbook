//! Crate dependencies as EvCxR `:dep` lines.

use crate::CrateDependency;

fn valid_name(name: &str) -> bool {
    let mut chars = name.chars();
    chars
        .next()
        .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

fn valid_version(version: &str) -> bool {
    !version.is_empty()
        && version
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || ".*^~<>=,+- ".contains(c))
}

fn valid_feature(feature: &str) -> bool {
    !feature.is_empty()
        && feature
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "_-/".contains(c))
}

impl CrateDependency {
    /// Parses `name` or `name@version`; a missing version means `*`.
    pub fn parse(spec: &str) -> Result<Self, String> {
        let (name, version) = spec.split_once('@').unwrap_or((spec, "*"));
        let dep = Self {
            name: name.trim().to_owned(),
            version: version.trim().to_owned(),
            features: Vec::new(),
        };
        dep.validate()?;
        Ok(dep)
    }

    /// Refuses anything that could break out of a `:dep` line: the values come from notebook files and the webview.
    pub fn validate(&self) -> Result<(), String> {
        if !valid_name(&self.name) {
            return Err(format!("invalid crate name: {:?}", self.name));
        }
        if !valid_version(&self.version) {
            return Err(format!(
                "invalid version for {}: {:?}",
                self.name, self.version
            ));
        }
        if let Some(bad) = self.features.iter().find(|f| !valid_feature(f)) {
            return Err(format!("invalid feature for {}: {bad:?}", self.name));
        }
        Ok(())
    }

    /// The line to send to an EvCxR kernel, e.g. `:dep serde = { version = "1", features = ["derive"] }`.
    pub fn dep_line(&self) -> Result<String, String> {
        self.validate()?;
        if self.features.is_empty() {
            return Ok(format!(":dep {} = \"{}\"", self.name, self.version));
        }
        let features = self
            .features
            .iter()
            .map(|f| format!("\"{f}\""))
            .collect::<Vec<_>>()
            .join(", ");
        Ok(format!(
            ":dep {} = {{ version = \"{}\", features = [{features}] }}",
            self.name, self.version
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_name_with_optional_version() -> Result<(), String> {
        let bare = CrateDependency::parse("serde")?;
        assert_eq!((bare.name.as_str(), bare.version.as_str()), ("serde", "*"));
        let pinned = CrateDependency::parse(" tokio@1.40 ")?;
        assert_eq!(
            (pinned.name.as_str(), pinned.version.as_str()),
            ("tokio", "1.40")
        );
        Ok(())
    }

    #[test]
    fn rejects_input_that_could_escape_the_dep_line() {
        for spec in ["", "@1", "a b", "a\n:dep b", "serde@1\"", "1serde", "a@"] {
            assert!(CrateDependency::parse(spec).is_err(), "{spec:?}");
        }
        let bad_feature = CrateDependency {
            name: "serde".into(),
            version: "1".into(),
            features: vec!["x\"]\n".into()],
        };
        assert!(bad_feature.dep_line().is_err());
    }

    #[test]
    fn formats_plain_and_featured_dependencies() -> Result<(), String> {
        let mut dep = CrateDependency::parse("serde@1")?;
        assert_eq!(dep.dep_line()?, ":dep serde = \"1\"");
        dep.features = vec!["derive".into(), "rc".into()];
        assert_eq!(
            dep.dep_line()?,
            ":dep serde = { version = \"1\", features = [\"derive\", \"rc\"] }"
        );
        Ok(())
    }
}
