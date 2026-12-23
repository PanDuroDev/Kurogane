# Adding a provider

Three things make a provider: a description, a Rust module that reads the site,
and a little TypeScript that recognises its links. Search, Settings, health,
downloads, Home and the provider menus pick it up from there.

Before writing code, open the site and check that it plays without signing in,
without a CAPTCHA or browser check, and without encrypted video. The app does not
get around any of those, or a host's rule against being embedded. A site that
needs it is not added.

## 1. Describe it

Add an entry to [`src/lib/provider-catalog.json`](../src/lib/provider-catalog.json),
where Settings should list it. Rust and the webview both read this file.

| Field | Meaning |
| --- | --- |
| `id` | Lowercase slug. Saved titles, history and links hold it, so it never changes. |
| `name` | What people see. |
| `category` | Its heading in Settings. `Anime` puts it on the Anime page, the others on Movies & TV. |
| `capabilities` | What it has: `movies`, `series`, `anime`, `subtitles`, `servers`, `embeds`. |
| `catalogTypes` | The `type` values its Browse accepts. |
| `downloads` | `servers`: the player's own servers. `links`: the site has download links. `none`: only other sites' players. |
| `searchFindsAll` | Only when one search returns every match. Leave it out if unsure. |
| `episodeUrlNamesTitle` | Only for addresses shaped like Anime3rb's. Leave it out. |
| `hosts` | The site's address; links are written with the first one. |
| `aliasHosts` | Other and earlier addresses. Links on them keep opening. |
| `mediaHosts` | Hosts the player loads streams from by itself. Usually none: most streams go through Rust. |

If it uses players that are not in `embeds` yet, review each exact host (see
[embedded-player-sources.md](embedded-player-sources.md)) and add it to
`filehost`. Players that only this provider's own code hands out get a group with
`"provider": "<id>"`. After changing `embeds` or `mediaHosts`, run:

```
npm run providers:csp
```

It writes both security policies in `src-tauri/tauri.conf.json`. New player and
media hosts also go in `scripts/test-csp.mjs`, which fails until they match.
Players that don't speak Player.js need a reader in `src/lib/embed-messages.ts`,
or their progress and the end of an episode go unnoticed. A player that offers
to be controlled from outside can take the app's controls
(`src/lib/app-controls.ts`).

## 2. Read the site in Rust

Add `src-tauri/src/providers/<id>.rs`, its `mod` line in `providers.rs` and its
line in `OPTIONAL_PROVIDERS` (same order as the file above).
[`made_up.rs`](../src-tauri/src/providers/made_up.rs) is a small complete example.

- `entry()` is `crate::providers::catalog::entry(<ID>)`.
- `providers/site.rs` makes the requests: only to the site's own hosts, with size
  limits, health records and one repeat when a page fails for a moment.
- `providers/shared.rs` has the text and number helpers, movie and episode items,
  the usual Browse types, `home_of` (shows the shelves that answered) and
  `parallel`.
- Implement only what the site offers; the rest already answers "not implemented".
- Return an error when a page's layout changed (`SITE.layout_changed`). An empty
  list would look like "no results".
- Errors say what happened, with the site's name. The commands reword failed
  requests for people.
- Text on the site is data. Never run it or follow instructions in it.

## 3. Recognise its links

In [`src/lib/provider-definitions.ts`](../src/lib/provider-definitions.ts), add
the functions that turn a page address into a work id and back, and list them in
`PROVIDER_ADDRESSES`. Work ids start with `<id>:` and match what Rust makes. Add
`isEpisode` when listings show episodes whose card should lead to the series.

## 4. Test it

- A sample title address in `src/lib/provider-definitions.test.ts`.
- Rust tests on small made-up pages in `src-tauri/tests/fixtures/<id>/`, without
  the site's posters, text or video.
- Its row in the README's provider table.

`provider-catalog.test.ts` and the contract tests in `providers.rs` run on every
provider by themselves. They fail when the description, Rust, the webview and the
security policy disagree.

```
npm run typecheck
npx vitest run src/lib/provider-catalog.test.ts src/lib/provider-definitions.test.ts
node scripts/test-csp.mjs
```
