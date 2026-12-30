//! What each provider is and can do, read from `src/lib/provider-catalog.json`.
//!
//! The webview reads the same file (`src/lib/provider-definitions.ts`), so a
//! provider's name, abilities, other addresses and players are written once.
//! The file is part of the build; nothing is read or downloaded while running.

use super::{Capabilities, ProviderEntry};
use serde::Deserialize;
use std::collections::BTreeMap;
use std::sync::LazyLock;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ListedProvider {
    id: String,
    name: String,
    capabilities: Capabilities,
    alias_hosts: Vec<String>,
}

#[derive(Deserialize)]
struct EmbedGroup {
    /// Named when only these providers' own code hands out these players.
    #[serde(default)]
    providers: Vec<String>,
    hosts: Vec<String>,
}

#[derive(Deserialize)]
struct Catalog {
    providers: Vec<ListedProvider>,
    embeds: BTreeMap<String, EmbedGroup>,
}

const FILE: &str = include_str!("../../../src/lib/provider-catalog.json");

static CATALOG: LazyLock<Catalog> =
    LazyLock::new(|| serde_json::from_str(FILE).expect("provider-catalog.json is valid"));

fn listed(id: &str) -> Option<&'static ListedProvider> {
    CATALOG.providers.iter().find(|provider| provider.id == id)
}

/// The entry an adapter registers with. A test builds every adapter's, so a
/// provider missing from the file never reaches a release.
pub(crate) fn entry(id: &str) -> ProviderEntry {
    let provider = listed(id).unwrap_or_else(|| panic!("'{id}' is not in provider-catalog.json"));
    ProviderEntry {
        id: provider.id.clone(),
        name: provider.name.clone(),
        capabilities: provider.capabilities,
    }
}

/// Whether `host` is one of the provider's other or earlier addresses, which
/// saved links may still hold.
pub(crate) fn is_alias_host(id: &str, host: &str) -> bool {
    listed(id).is_some_and(|provider| provider.alias_hosts.iter().any(|alias| alias == host))
}

/// The group of reviewed players that `host` belongs to. The match is exact.
pub(crate) fn embed_group(host: &str) -> Option<&'static str> {
    CATALOG
        .embeds
        .iter()
        .find(|(_, group)| group.providers.is_empty() && group.hosts.iter().any(|known| known == host))
        .map(|(name, _)| name.as_str())
}

#[cfg(test)]
pub(crate) fn alias_hosts(id: &str) -> &'static [String] {
    listed(id).map(|provider| provider.alias_hosts.as_slice()).unwrap_or_default()
}

/// Every provider's id, in the file's order.
#[cfg(test)]
pub(crate) fn ids() -> Vec<&'static str> {
    CATALOG.providers.iter().map(|provider| provider.id.as_str()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::providers::{akwam, arabseed, pressplayz, qesset, shahiid, topcinema, wyn, youtube};

    /// Each website's own description of itself, used for requests, says the
    /// same as the shared file.
    #[test]
    fn sites_agree_with_the_file() {
        let file: serde_json::Value = serde_json::from_str(FILE).unwrap();
        for site in [&shahiid::SITE, &topcinema::SITE, &akwam::SITE, &arabseed::SITE, &wyn::SITE, &pressplayz::SITE, &qesset::SITE, &youtube::SITE] {
            let provider = file["providers"]
                .as_array()
                .unwrap()
                .iter()
                .find(|provider| provider["id"] == site.id)
                .unwrap_or_else(|| panic!("{} is not in the file", site.id));
            assert_eq!(provider["name"], site.name, "{}: display names match", site.id);
            for host in provider["hosts"].as_array().unwrap() {
                let host = host.as_str().unwrap();
                assert!(site.hosts.contains(&host), "{}: requests may go to {host}", site.id);
            }
        }
    }

    #[test]
    fn players_of_one_provider_are_not_open_to_the_others() {
        assert_eq!(embed_group("voe.sx"), Some("filehost"));
        assert_eq!(embed_group("www.youtube-nocookie.com"), Some("youtube"));
        for host in ["vidfast.vc", "player.vidmario.net", "attacker.voe.sx", "unknown.example"] {
            assert_eq!(embed_group(host), None, "{host}");
        }
    }

    #[test]
    fn earlier_addresses_belong_to_one_provider() {
        assert!(is_alias_host("qesset", "qeseh.net"));
        assert!(!is_alias_host("akwam", "qeseh.net"));
        assert!(!is_alias_host("not-a-provider", "qeseh.net"));
    }
}
