//! Strict SemVer 2.0 versions (`MAJOR.MINOR.PATCH[-pre][+build]`, optional leading `v`) and their ordering.

use std::cmp::Ordering;

#[derive(Debug, PartialEq, Eq)]
pub struct Version {
    core: [u64; 3],
    pre: Vec<String>,
}

fn numeric(part: &str) -> Option<u64> {
    let valid = !part.is_empty()
        && part.bytes().all(|b| b.is_ascii_digit())
        && (part == "0" || !part.starts_with('0'));
    valid.then(|| part.parse().ok()).flatten()
}

impl Version {
    pub fn parse(text: &str) -> Option<Self> {
        let text = text.strip_prefix('v').unwrap_or(text);
        // Build metadata does not take part in precedence.
        let text = text.split_once('+').map_or(text, |(v, _)| v);
        let (core, pre) = text
            .split_once('-')
            .map_or((text, None), |(c, p)| (c, Some(p)));
        let mut parts = core.split('.');
        let version = [
            numeric(parts.next()?)?,
            numeric(parts.next()?)?,
            numeric(parts.next()?)?,
        ];
        if parts.next().is_some() {
            return None;
        }
        let pre: Vec<String> =
            pre.map_or(Vec::new(), |p| p.split('.').map(str::to_owned).collect());
        let valid_pre = pre.iter().all(|id| {
            !id.is_empty()
                && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
                && (!id.bytes().all(|b| b.is_ascii_digit()) || numeric(id).is_some())
        });
        valid_pre.then_some(Self { core: version, pre })
    }
}

fn compare_ident(a: &str, b: &str) -> Ordering {
    let digits = |s: &str| s.bytes().all(|c| c.is_ascii_digit());
    match (digits(a), digits(b)) {
        // Both numeric and without leading zeros: longer means bigger, then text order.
        (true, true) => a.len().cmp(&b.len()).then_with(|| a.cmp(b)),
        (true, false) => Ordering::Less,
        (false, true) => Ordering::Greater,
        (false, false) => a.cmp(b),
    }
}

impl Ord for Version {
    fn cmp(&self, other: &Self) -> Ordering {
        self.core
            .cmp(&other.core)
            .then_with(|| match (self.pre.is_empty(), other.pre.is_empty()) {
                (true, true) => Ordering::Equal,
                (true, false) => Ordering::Greater,
                (false, true) => Ordering::Less,
                (false, false) => {
                    let mut by_ident = self
                        .pre
                        .iter()
                        .zip(&other.pre)
                        .map(|(a, b)| compare_ident(a, b));
                    by_ident
                        .find(|o| o.is_ne())
                        .unwrap_or_else(|| self.pre.len().cmp(&other.pre.len()))
                }
            })
    }
}

impl PartialOrd for Version {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(s: &str) -> Version {
        Version::parse(s).unwrap_or_else(|| panic!("{s} should parse"))
    }

    #[test]
    fn ordering_follows_semver() {
        // The precedence chain of the SemVer 2.0 specification.
        let chain = [
            "1.0.0-alpha",
            "1.0.0-alpha.1",
            "1.0.0-alpha.beta",
            "1.0.0-beta",
            "1.0.0-beta.2",
            "1.0.0-beta.11",
            "1.0.0-rc.1",
            "1.0.0",
            "1.0.1",
            "1.1.0",
            "2.0.0",
        ];
        for pair in chain.windows(2) {
            assert!(v(pair[0]) < v(pair[1]), "{} < {}", pair[0], pair[1]);
        }
        assert!(v("v1.0.1") > v("1.0.0"));
        assert!(v("0.1.0-beta.1") < v("0.1.0"));
        assert!(v("1.10.0") > v("1.9.0"));
        assert_eq!(v("1.0.0+build.5"), v("1.0.0+other"));
    }

    #[test]
    fn invalid_versions_are_rejected() {
        for bad in [
            "",
            "1",
            "1.0",
            "1.0.0.0",
            "01.0.0",
            "1.0.x",
            "latest",
            "1.0.0-",
            "1.0.0-a..b",
            "1.0.0-01",
            "vv1.0.0",
            "-1.0.0",
        ] {
            assert!(Version::parse(bad).is_none(), "{bad}");
        }
    }
}
