# Iris Analytics — Zero-Spam Developer Distribution Playbook

> **Core philosophy:** Automate research, packaging, and surface area with AI (e.g., DeepSeek Flash). Keep human judgment, engineering proof, and community conversations 100% human.

---

## Why Naive "AI Distribution" Fails (And What Actually Works)

Developers have an instant radar for AI-generated hype. Using an LLM to auto-reply on Reddit, X, or Hacker News — or to churn out generic blog filler — leads to downvotes, bans, and permanent reputation damage.

Meanwhile, building open-source, MIT-licensed devtools with no immediate monetization pressure is an **unfair advantage**: it builds **founder distribution capital** (GitHub stars, developer trust, inbound DMs) that compounds across every product or SaaS you build later.

**The repeatable formula:**
1. Own a razor-sharp 1-sentence wedge (*"80% of PostHog in a single 13 MB Go + SQLite binary"*).
2. Place the product inside catalogs where self-hosters and developers already browse.
3. Lead every public post with **verifiable engineering proof** (benchmarks, live demo, honest trade-offs) — never generic pitch copy.
4. Use LLMs ethically as a **signal-listening radar** and **code-verified content factory**, while keeping every community interaction genuinely human.

---

## Layer 1: Passive Ecosystem Distribution (Where Developers Already Shop)

Before promoting on social feeds, place Iris in high-intent discovery surfaces:

1. **1-Click Self-Hosting Catalogs**
   - Submit official templates to **Dokploy** (`Dokploy/templates`), **Coolify** (`coollabsio/coolify`), and **Railway**.
   - Developers browse these catalogs searching for *"analytics"* and deploy with one click.
2. **MCP Server Directories (High-Leverage 2026 Wedge)**
   - Almost no self-hosted analytics tool ships native MCP support (`iris-server mcp` / HTTP `/mcp`).
   - List Iris in `modelcontextprotocol/servers`, `awesome-mcp-servers`, **Smithery**, and **Glama**.
3. **Curated Open-Source Lists**
   - Submit clean, factual PRs to `awesome-selfhosted` and `awesome-go`.
4. **Live Zero-Signup Demo + Public Dogfooding + Badges**
   - Host `demo.iris.vatsalp.com` running `iris-server seed-demo` so anyone can click Overview, Funnels, Feature Flags, Web Vitals, and IrisQL in 2 seconds with zero signup.
   - Dogfood Iris live on `vatsalp.com` and the Iris marketing site.
   - Offer opt-in *"Analytics by Iris"* footer badges and GitHub README live visitor SVG badges.

---

## Layer 2: High-Trust Human Launch Moments (Proof > Pitch)

Developers ignore *"Check out my new analytics tool!"* They stop scrolling for verifiable technical artifacts:

1. **Show HN (Tue–Thu, 8:00–10:00 AM US Eastern)**
   - **Title:** `Show HN: Iris – 80% of PostHog in a single 13 MB Go + SQLite binary (92k ev/s)`
   - **First comment:** Radical PostHog-style honesty — explain the SQLite WAL + hybrid projection architecture, share real Apple M4 benchmarks (`92,300 ev/s` batch ingest, `946 ns` flag evaluation), link the live zero-signup demo, and explicitly list what Iris does **not** do yet (50M+ events/day clusters, enterprise SSO/HIPAA, full video session replay).
2. **`r/selfhosted`**
   - Lead with an Ink Dark Mode screenshot + **"1 binary, ~40 MB RAM, backup via `cp iris.db`, zero ClickHouse/Kafka."**
3. **`r/golang`**
   - Skip product marketing; post a pure **engineering teardown**: *"How we pushed SQLite WAL to 92k ev/s and 946 ns feature flags in Go + `embed.FS` (and the bugs our deterministic reliability oracle caught)."*
4. **X / Bluesky (20-Second Visual Hook)**
   - One tight 20-second recording: 6-line `docker-compose.yml` → `iris-server seed-demo` → click Funnels & toggle a Feature Flag → ask Claude Code / Cursor via MCP *"Which page has the worst LCP?"*

---

## Layer 3: Ethical AI Distribution Engines (Using DeepSeek Flash Credits)

Build three reusable pipelines that work for Iris, Litmus, Hostbox, and future SaaS products:

### 1. Pain-Signal Radar (Daily 5-Minute Opportunity Digest)
- Scheduled job polls public APIs (`hn.algolia.com/api/v1/search_by_date`, public Reddit JSON feeds for `r/selfhosted`, `r/nextjs`, `r/golang`, `r/SideProject`, `r/webdev`, and GitHub search) for high-intent pain queries:
  - *"PostHog self-host RAM"* / *"PostHog too heavy"*
  - *"Plausible ClickHouse OOM"*
  - *"lightweight self-hosted analytics SQLite"*
  - *"simple self-hosted feature flags Go"*
  - *"analytics MCP server"*
- **DeepSeek Flash** scores 500 posts/day down to the **top 3–5 genuinely relevant threads**, explains why the product fits, and drafts a brief, transparent starting note.
- **Human loop:** You review for 5 minutes, rewrite in your own voice, and reply genuinely. One helpful reply on a Google-indexed thread drives organic traffic for years.

### 2. Programmatic SEO + AI-Search (GEO) Guide Factory
- Developers increasingly discover devtools by asking ChatGPT, Perplexity, Claude, and Google ultra-specific questions (*"lightweight self-hosted analytics Next.js App Router Hetzner"*).
- Use DeepSeek Flash + automated build/syntax validation to publish 25+ concise, code-verified pages:
  - Comparisons: `/vs/posthog`, `/vs/plausible`, `/vs/umami`, `/vs/ga4`, `/vs/goatcounter`
  - Hosting guides: `/guides/dokploy`, `/guides/coolify`, `/guides/hetzner`, `/guides/fly-io`, `/guides/railway`, `/guides/raspberry-pi`
  - Framework guides: `/guides/nextjs-app-router`, `/guides/astro`, `/guides/sveltekit`, `/guides/remix`, `/guides/hugo`
- Keep `sitemap.xml`, `robots.txt`, and `llms.txt` / `llms-full.txt` updated so both search engines and coding/research agents recommend Iris accurately.

### 3. "Git-to-Distribution" Build-in-Public Compiler
- After each meaningful milestone, feed `git log` + Go benchmark output to DeepSeek Flash to generate first drafts of:
  - A technical engineering post for `vatsalp.com` / dev.to / Hashnode
  - A 5-post technical X/Bluesky thread outline
  - Crisp GitHub Release notes grounded strictly in real diffs and real measurements.

---

## Layer 4: The Compounding Habit

For every 3 hours of building, spend 30 minutes shipping a **public artifact** (a benchmark chart, a 15-second demo clip, a catalog PR, or an honest engineering postmortem). Across Iris, Litmus, and future projects, this compounds into an audience of builders who already trust your taste before your next launch day.
