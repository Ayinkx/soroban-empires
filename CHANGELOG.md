# Changelog

All notable changes to Soroban Empires are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).
For future releases, add a version, release date, and comparison link.

---

## [Unreleased]

### Added

- **Website** — the landing page is live at <https://soroban-empires.vercel.app>. A production build without the game's settings shows a "not online yet" notice instead of errors, and does not contact a wallet or server
- Preview image for shared links (`frontend/public/preview.png`)
- **Trading in the game** — the trade screen creates, accepts and cancels offers with a wallet signature, lets the player choose when an offer expires, and lists the player's own offers, including expired ones that can be cancelled for a refund
- **`GalaxyClient.abandonSystem`** and a working "abandon" button in the frontend (#102)
- **`set_resources_contract`** on galaxy-map, called by both deployment scripts
- **`get_active_event`** on galaxy-map, which returns the raid or surge currently affecting a system
- **`season_reset` event** on galaxy-map
- **Real SQL in the backend tests** — an in-memory Postgres (PGlite) runs the migrations and queries, so the full-stack test no longer needs Docker
- `pnpm-lock.yaml` is committed, so every install gets the same packages
- Skip link and `<main>` landmark (#99), and empty states for fleet and resources (#119)
- **SECURITY.md** — private vulnerability reporting path (GitHub security advisory) and a testnet-only scope statement (#109)
- **Stellar/Soroban glossary** — `docs/glossary.md` defines every chain-specific term used across the docs, each linked to official Stellar docs (#110)
- **Pull request template** — `.github/PULL_REQUEST_TEMPLATE.md` prompts for the linked issue, tests, TDD, and mutation testing (#111)
- **Admin-mint regression test** — `admin_mint_still_works_after_sac_admin_handoff` connects the SAC admin handoff to the admin-only `mint` path in one test (#137)
- **Recently active players widget** — landing page lists the most recently active players, backed by a new `GET /player/recent` route (#311)
- **Full-stack backend integration test** — mock Soroban RPC → real indexer/processor → dockerized Postgres → API routes, run via `pnpm test` (#309)
- **`getNetworkInfo` example** — SDK README section and runnable `sdk/examples/network-info.ts` (#310)
- **Grid-boundary movement tests** — `move_fleet` coverage for the (0,0) and max-coordinate corners, including no wrap-around (#308)

### Changed

- Node.js 24 or newer is now required. The checks run on Node 24, because Node 20 no longer gets security fixes
- **Breaking (contracts):** galaxy-map must be told its resources contract with `set_resources_contract` before systems can be upgraded
- **Breaking (contracts):** `create_alliance` only accepts names of 1 to 64 bytes
- galaxy-map keeps each player's alliance membership in persistent storage instead of instance storage
- **Breaking (API):** `/trades` is read-only. Offers are made on-chain, where the contract holds the resources
- **Breaking (SDK):** `TradeClient` always needs a signer and an expiry (#123, #129), alliance IDs are `u32` numbers (#124), `leaveAlliance` takes no alliance ID (#125), and `createAlliance` returns the new ID (#128)
- Invalid `limit` and `offset` values get a 400 (#65), and the leaderboards honour `limit` (#68)
- CI cancels outdated runs (#165) and every job has a time limit (#166)
- `docker-compose.yml` Postgres host port is configurable via `POSTGRES_PORT` and the service has a `pg_isready` healthcheck (#309)
- `startIndexer` accepts `allowHttp` for local/test RPC endpoints (#309)

### Fixed

- The top menu no longer makes the page scroll sideways on narrow screens
- **Free upgrades** — any player could call `upgrade_system` on galaxy-map directly and pay no Plasma. Only the resources contract can call it now
- **Raids and surges never ended** — their effect on a system is now undone when the next event is due
- **Season reset** left players listed as owners of systems they no longer had
- **Empty galaxy on a new deployment** — nothing ever created the star systems in the database, so `/galaxy` stayed empty. The indexer now reads them from the contract
- **The indexer could not start on a new database** — it asked for a ledger that Soroban RPC rejects
- **The indexer rejected resource and unit events**, because Soroban enums decode to arrays
- The indexer logs and skips a single event that the database refuses, and saves the others
- **Events counted twice** when a poll cycle failed halfway or was slower than the poll interval
- The backend ignored its `.env` file
- Overflow and pause guards in the contracts (#31, #32, #33, #43, #46, #49, #56)
- Error responses no longer leak internal messages (#62), and malformed JSON gets a 400 (#63)
- Battle results count towards wins and losses (#84)
- The backend survives a dropped database connection (#79), and is ready without an indexer (#80)
- `GalaxyClient` returns `resourceType` as a string (#122), and addresses with a wrong checksum are rejected (#133)
- Frontend fixes: #88, #93, #94, #98, #100, #104, #111, #113
- Scripts are executable, and `dev.sh` (#171) and `benchmark-resources.sh` (#172) work again
- Known vulnerabilities in npm and Cargo dependencies
- Documentation that described features or guarantees the game does not have
- **resources contract builds and lints again** — `upgrade_system` passed `&Env` to `balance`, the test `StarSystem` mock was missing `upgrade_level`, and `burn_plasma` had two `needless_borrow` clippy errors; all were blocking `cargo test` for the package (#137)
- Fleet contract test mock `StarSystem` was missing `upgrade_level`, so the fleet tests did not compile (#308)

---

## [0.1.0] - 2026-12-31

Baseline for the current package version at this date; this is not a tagged release.
The older month headings are historical notes, not verified release boundaries.

## October 2026

### Added

- **AllianceClient** — new SDK client for managing in-game alliances; alliance event indexing wired into the backend indexer (#82, #140)
- **System upgrades** — plasma cost and defense bonus applied when upgrading a star system (#176)
- **Paginated galaxy API** — `/galaxy` endpoint supports `page` and `pageSize` query params; frontend renders a scalable virtual map (#181)
- **Rate limiter config** — `standardLimiter` and `strictLimiter` middleware added to all routes (#180)
- **Network indicator** — live network badge in the frontend showing testnet/mainnet status (#180)
- **Onboarding modal** — first-visit walkthrough for new players (#139)
- **Galaxy empty state** — dedicated empty-state component when no systems are claimed (#138)
- **Shared notification toasts** — all frontend error and success states routed through a unified toast system (#160)
- **Full-loop integration test** — Soroban integration test spanning all four contracts: galaxy-map, fleet, resources, battle (#186)
- **Playwright E2E test** — connect-wallet → view-galaxy flow tested in headless Chromium (#185)
- **Route parameter validation** — middleware validates all route params before handlers run (#185)
- **localStorage persistence** — last-selected star system survives page refresh (#185)
- **Backend observability** — health endpoint hardened; testnet safety checks added (#186)
- **CODEOWNERS** — ownership file mapping directories to GitHub teams (#180)

### Changed

- Season reset for `galaxy-map`, `fleet`, and `resources` contracts now guards against reopening already-mined periods (#178)
- Unit type matchups applied to attack power calculations in the battle contract (#182)

---

## September 2026

### Added

- **Stellar SDK v17 upgrade** — SDK and frontend updated to `@stellar/stellar-sdk` v17; breaking XDR changes resolved
- **Trustline support** — `useTrustlines` hook and `ResourceSetupBanner` component guide players through establishing trustlines before mining (#134, #135)
- **Mining goes live on testnet** — resources contract mint/burn wired end-to-end; tested against live testnet deployment
- **Live testnet addresses** — contract IDs documented in `docs/` for all four deployed contracts (#187)
- **Dependabot config** — automated dependency updates for npm and cargo (#158)
- **Prettier CI** — formatting enforced in CI with `--check`; `.prettierignore` and `.prettierrc` added (#158)
- **Dark / light mode toggle** — shared CSS design tokens and `ThemeToggle` component (#123, #124)
- **Copy wallet address** — one-click clipboard button on the player profile (#125)
- **Open Graph meta tags** — social sharing previews for the app (#126)
- **Seasonal reset design doc** — `docs/seasonal-reset-design.md` outlining the planned wipe cycle (#183)
- **CODE_OF_CONDUCT** — contributor code of conduct added at repo root (#180)
- **Dev script** — `scripts/dev.sh` starts all services in one command (#180)
- **OpenAPI spec** — `docs/openapi.yaml` documents all backend REST endpoints (#181)

### Fixed

- `resources` contract: `reset_season` no longer re-opens already-mined periods (#178)
- Backend: missing `systemId` in galaxy route now returns a 400 instead of a 500 (#185)
- ESLint config added; Clippy CI job lint-checks all Rust contracts on every PR (#178)

---

## August 2026

### Added

- **Four Soroban contracts reach feature-complete state**: `galaxy-map`, `fleet`, `resources`, `battle` — all core game logic implemented and unit-tested
- **BattleClient** — SDK client with pure helpers: `didAttackerWin`, `getBattleLoser`, `wasBattleDecisive`
- **FleetClient** — SDK client with `getFleet`, `getUnitCost`, `calculateFleetAttack`, `calculateFleetDefense`, `isFleetEmpty`
- **ResourcesClient** — SDK client with `getBalance`, `getAllBalances`
- **GalaxyClient** — SDK client with `getSystem`, `getPlayerSystems`, `getGridSize`
- **SorobanEmpiresClient** — top-level RPC client with testnet helper; exported from `sdk/src/index.ts`
- **Backend indexer** — `processEvent`, `processSystemClaimed`, `processBattleResolved` event processors
- **Backend routes** — galaxy, player, battle, and leaderboard REST endpoints fully implemented
- **PostgreSQL schema** — `star_systems`, `players`, `battles`, `resource_events` tables
- **DB queries** — `fetchAllStarSystems`, `fetchPlayerByAddress`, `saveBattle`, leaderboard query
- **Rate limiters** — `standardLimiter` and `strictLimiter` middleware scaffolded
- **Error handler middleware** — centralised Express error handler
- **Engineering guidelines** — TDD, SOLID, single-responsibility, and naming conventions documented in `docs/engineering-guidelines.md`
- **Game mechanics doc** — galaxy, resources, fleets, battle, and future mechanics described in `docs/game-mechanics.md`

### Changed

- `galaxy-map` and `resources` contracts deployed to testnet; contract IDs committed to `.env.testnet`

---

## July 2026

### Added

- **Project scaffold** — monorepo structure: `contracts/`, `sdk/`, `frontend/`, `backend/`, `docs/`, `scripts/`
- **Frontend landing page** — hero section, feature highlights, game-loop explainer, connect-wallet stub
- **React entry point** — Vite + React app bootstrapped with global CSS variables
- Initial `README.md`, `docs/architecture.md`, and CI configuration

[0.1.0]: https://github.com/Ayinkx/soroban-empires/compare/8b4caa946595272a9f7e97eb01fb8756156a222f...7fd9835b903755dffd6f2ee32724cf73e905fec0
