# VaultPress — One-Click Obsidian Publisher

Turn Obsidian notes into clean, newsletter-ready HTML (Substack, Beehiiv, ConvertKit), standard Astro/Hugo/Quartz Markdown PRs, Ghost posts, and WordPress posts — without leaking `[[wikilinks]]`, `%%comments%%`, or broken callouts.

## Features

### Free Forever
- **Copy Clean HTML for Substack / Beehiiv**: Converts Obsidian callouts (`> [!tip]`), `==highlights==`, `[[wikilinks]]`, `%%comments%%`, GFM tables, headings, lists, blockquotes, fenced code blocks, and Mermaid diagrams into clean inline-styled HTML.
- **Copy Clean Markdown**: Standard CommonMark/GFM output ready for Astro, Hugo, Quartz, or static blogs.
- **Preview Compiled Output**: Safe in-Obsidian preview modal with extracted local image summary and one-click copy buttons.
- Works on desktop **and** mobile (`isDesktopOnly: false`).

### Optional Payments (VaultPress Pro)
- **Ghost Admin API** (HS256 WebCrypto JWT): Automatically uploads local images and performs **idempotent create/update** via `vaultpress_ghost_id` frontmatter (no duplicate drafts).
- **WordPress REST API** (Application Passwords): Uploads media and performs **idempotent create/update** via `vaultpress_wp_id` frontmatter.
- **GitHub SSG PR Bridge** (Astro / Hugo / Quartz): Commits clean Markdown and local images on a fresh branch and opens a Pull Request directly against `api.github.com`.

> **Optional Payments Disclosure**: VaultPress is free to install and use for unlimited local HTML/Markdown compilation and preview. Optional external Pro license keys (one-time `$29` Solo / `$79` Team) can be activated in plugin settings via `https://license.veylunex.com` with a 14-day offline grace period. No VaultPress account is required.

## Privacy & Security
- Zero telemetry and zero cloud custody of your notes.
- Ghost Admin API keys, WordPress Application Passwords, and GitHub Fine-Grained PATs are sent directly to your configured endpoint using Obsidian's `requestUrl`.
- License activation sends only your license key, product slug (`c3-vaultpress`), and a random local device ID to `https://license.veylunex.com`.

## Support
- Website: https://tb.veylunex.com/store.html
- Email: `xtladf8@gmail.com`
- License: MIT
