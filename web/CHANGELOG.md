# iris-analytics

## 2.0.0

### Major Changes

- Default `autocapture` to `{ pageviews: true }` when omitted (explicit `autocapture: false` remains supported) so Quick Start works out of the box.
- Make `Iris` and `Transport` 100% SSR / Next.js App Router safe by moving timer and DOM listener registration from constructor into `start()` and guarding all browser globals.
- Add drop-in zero-bundler `<script defer src="/t.js" data-site="...">` IIFE entrypoint embedded directly in the Iris Go binary.
- Add Product OS SDK capabilities: deterministic feature flags (`loadFlags()`, `isFeatureEnabled()`), frontend error tracking (`autocapture.errors`), rage-click detection (`autocapture.rageClicks`), declarative HTML events (`data-iris-event` / `data-iris-prop-*`), and opt-in `respectDNT` / `ignoreBots`.
- Harden delivery transport: automatic `<= 50` batch chunking (preventing HTTP 413 burst drops), trailing-slash host normalization, `text/plain` zero-preflight unload beacons, bounded offline retry queue on `online`, ancestor-aware `.iris-ignore` / `[data-iris-ignore]`, SVG click safety, and build-time injected `SDK_VERSION`.

## 1.1.0

### Minor Changes

- 4012b01: Add site-timezone-aware visitor rotation and site-scoped 30-minute inactivity sessions, and include stable event IDs, occurrence timestamps, wire versions, and SDK versions in the ingestion contract.

## 1.0.0

### Major Changes

- 09eb724: Release Iris Analytics 1.0.0 as the first stable version.
