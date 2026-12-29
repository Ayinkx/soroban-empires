# 🌌 Soroban Empires

> A fully on-chain strategy game built on the Stellar network. Conquer star systems, mine resources, build fleets, and battle other players — all on-chain, all verifiable, all yours.

**Website: [soroban-empires.vercel.app](https://soroban-empires.vercel.app)** (landing page only for now; the game itself isn't online yet, see the [roadmap](#roadmap))

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![CI](https://github.com/Ayinkx/soroban-empires/actions/workflows/ci.yml/badge.svg)](https://github.com/Ayinkx/soroban-empires/actions/workflows/ci.yml)
[![Built on Stellar](https://img.shields.io/badge/Built%20on-Stellar-7B2D8B)](https://stellar.org)
[![Soroban](https://img.shields.io/badge/Smart%20Contracts-Soroban-blue)](https://soroban.stellar.org)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)
[![Good First Issues](https://img.shields.io/github/issues/Ayinkx/soroban-empires/good%20first%20issue)](https://github.com/Ayinkx/soroban-empires/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22)

---

## 🚀 Testnet

These testnet contracts are the 12 October 2026 deployment (grid size 8×8) of [Starbound Realms](https://github.com/OlaGreat/starbound-realms), the project this one started from. They are **older than the contracts in this repository**: trading, alliances, system upgrades and other newer functions are missing there. To play the current version, deploy it with [`./scripts/setup-testnet.sh`](scripts/setup-testnet.sh).

| Contract     | Address                                                    | Explorer                                                                                                            |
| ------------ | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `galaxy-map` | `CBT7KWIY6VGJ7UO4H3EEEJEFEJGFYKBRMORLP6ZZHDIGJNWIIBERQHCD` | [View ↗](https://stellar.expert/explorer/testnet/contract/CBT7KWIY6VGJ7UO4H3EEEJEFEJGFYKBRMORLP6ZZHDIGJNWIIBERQHCD) |
| `resources`  | `CCXFTWABMR2464IUGYSCSTHJSLRQY237BXCQLDOOYC7TZR7XGLH47FSL` | [View ↗](https://stellar.expert/explorer/testnet/contract/CCXFTWABMR2464IUGYSCSTHJSLRQY237BXCQLDOOYC7TZR7XGLH47FSL) |
| `fleet`      | `CDN4HG6MEGVEON5OXLNBXVISLYA47EFDFI6DWBHS7GNLONGGNBMVXJNF` | [View ↗](https://stellar.expert/explorer/testnet/contract/CDN4HG6MEGVEON5OXLNBXVISLYA47EFDFI6DWBHS7GNLONGGNBMVXJNF) |
| `battle`     | `CDOFURGGF2CCGEKUSWFRMNVA7T25VGOKCQDNJYEP52WYQJUNC65DJXCU` | [View ↗](https://stellar.expert/explorer/testnet/contract/CDOFURGGF2CCGEKUSWFRMNVA7T25VGOKCQDNJYEP52WYQJUNC65DJXCU) |

Resource tokens (Stellar Asset Contracts, administered by the `resources` contract so mining only needs the player's signature):

| Asset  | Symbol | Contract Address                                           |
| ------ | ------ | ---------------------------------------------------------- |
| Iron   | `IRON` | `CDOA5MBXJUGWT6AJL5AUFSO47VVRGUDWG7AQS2VXJ3G6HMRKUBBLMU33` |
| Energy | `NRGY` | `CADVDTZWE2XU6YZZLMDZUDV22DCENAJDTZWAJJUJEHVHR5CJAKZ5WUZF` |
| Plasma | `PLSM` | `CDCUCH2UXBHDASSXN2MTW3L4P3ZDL4UAL2YYFI3RI4A6ARACMMOBU3AD` |

Network: `Test SDF Network ; September 2015` — RPC: `https://soroban-testnet.stellar.org`

To browse the older deployment locally, copy `.env.testnet` into your `backend/.env` and `frontend/.env`.

---

## What is Soroban Empires?

Soroban Empires is a turn-based, on-chain strategy game where players compete for control of a procedurally generated galaxy. Every action — claiming a star system, mining resources, building a fleet, initiating a battle — is a transaction on the Stellar blockchain, executed by Soroban smart contracts.

Game state lives in the contracts, not on a central server, and every move can be checked on-chain. The contracts do have an admin account: it can mint resources, pause the game, reset a season, and choose which contracts are trusted. The [threat model](docs/threat-model.md) covers what that means for players.

**Game loop in one sentence:** Claim star systems → mine their resources → build fleets → conquer neighbors → dominate the galaxy.

---

## Why Stellar?

- **Speed** — Stellar finalizes transactions in ~5 seconds. Fast enough for a real game.
- **Cost** — Transaction fees are fractions of a cent. Players won't be priced out by gas.
- **Soroban** — A purpose-built smart contract platform with a clean auth model, predictable execution costs, and Rust-based contracts that compile to WASM.
- **Native assets** — In-game resources are real Stellar assets, not synthetic game tokens. They live on the Stellar DEX and can be traded freely.
- **Freighter** — Players connect with Freighter, the standard Stellar browser wallet. No new wallet to install for existing Stellar users.

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                         Frontend (React)                         │
│              Freighter Wallet  ·  Vite  ·  TypeScript            │
└──────────────────────┬──────────────────┬───────────────────────┘
                       │                  │
              Write Path                Read Path
                       │                  │
        ┌──────────────▼──┐    ┌──────────▼──────────────┐
        │  TypeScript SDK  │    │   Backend API (REST)     │
        │  (contract calls)│    │   Node.js · Express      │
        └──────────────┬──┘    └──────────┬───────────────┘
                       │                  │
        ┌──────────────▼──┐    ┌──────────▼───────────────┐
        │  Soroban RPC     │    │   PostgreSQL              │
        │  (Stellar node)  │    │   (indexed chain data)    │
        └──────────────┬──┘    └──────────▲───────────────┘
                       │                  │
        ┌──────────────▼──────────────────┴───────────────┐
        │              Soroban Smart Contracts              │
        │  galaxy-map · resources · fleet · battle          │
        └───────────────────────────────────────────────────┘
```

**Write path:** Frontend → TypeScript SDK → Soroban RPC → Contracts on-chain

**Read path:** Frontend → Backend REST API → PostgreSQL (data indexed from chain events)

All game-state mutations happen on-chain. The backend is read-only — it indexes contract events into Postgres for fast queries, leaderboards, and battle history, without the frontend hammering the RPC node.

---

## Smart Contracts

| Contract     | Description                                                                          |
| ------------ | ------------------------------------------------------------------------------------ |
| `galaxy-map` | Manages the galaxy grid. Tracks star system ownership, coordinates, and attributes.  |
| `resources`  | Issues and manages in-game resource tokens (Iron, Energy, Plasma) as Stellar assets. |
| `fleet`      | Handles fleet composition, unit construction, and fleet movement between systems.    |
| `battle`     | Resolves combat between fleets using on-chain randomness via Soroban `Prng`.         |

All contracts are written in Rust, compiled to WASM, and deployed to the Stellar network.

---

## Game Mechanics

### The Galaxy

The galaxy is a grid of star systems, each with:

- **Coordinates** (x, y) stored on-chain
- **Resource yield** — how much Iron, Energy, or Plasma it produces per cycle
- **Owner** — a Stellar address, or unclaimed (`None`)
- **Defense rating** — base defense value, modified by stationed fleet size

### Resources

Three resource types, each a native Stellar asset:

| Resource | Symbol | Use                       |
| -------- | ------ | ------------------------- |
| Iron     | `IRON` | Fleet construction        |
| Energy   | `NRGY` | Fleet movement & upkeep   |
| Plasma   | `PLSM` | Advanced units & upgrades |

Since they're real Stellar assets, players can trade them on the Stellar DEX, and each player sets up a one-time trustline to hold them (the app offers this after connecting a wallet). Resources are minted by an admin, and owners also mine their systems' yield passively: call `resources.mine` once per period to collect `resource_yield` for every full period elapsed since the last claim. The resources contract administers the asset contracts, so mining needs only the player's own signature.

### Fleets

Fleets are composed of units, each with attack and defense stats stored in the `fleet` contract. Players build units by spending resources, then move fleets between adjacent star systems.

### Battle

Battle is a separate action from moving — a player explicitly attacks a system owned by someone else by
calling `battle.resolve_battle`, naming that system's current owner as the defender. There's no location
requirement: an attacker's fleet doesn't need to be at the target system first. The `battle` contract:

1. Reads attacker and defender fleet stats
2. Applies combat modifiers (system defense rating, unit types)
3. Uses `Prng` for verifiable on-chain randomness
4. Writes the outcome — winner takes the system, loser fleet is reduced

All battle outcomes are emitted as contract events, indexed by the backend, and queryable via the REST API.

---

## Tech Stack

| Layer           | Technology                              |
| --------------- | --------------------------------------- |
| Smart Contracts | Rust · Soroban SDK v22                  |
| TypeScript SDK  | TypeScript · `@stellar/stellar-sdk` v17 |
| Frontend        | React 18 · Vite 6 · TypeScript          |
| Wallet          | Freighter (browser extension)           |
| Backend         | Node.js · Express · TypeScript          |
| Database        | PostgreSQL                              |
| Indexer         | Soroban event streaming                 |
| Testing         | Vitest · Playwright · axe-core          |
| Infra           | Docker · Docker Compose                 |
| CI              | GitHub Actions                          |

---

## Project Structure

```
soroban-empires/
├── contracts/              # Soroban smart contracts (Rust)
│   ├── galaxy-map/
│   ├── resources/
│   ├── fleet/
│   └── battle/
├── sdk/                    # TypeScript SDK
│   └── src/
├── frontend/               # React + Vite frontend
│   └── src/
├── backend/                # Node.js indexer + REST API
│   └── src/
│       ├── indexer/        # Soroban event listener
│       ├── api/            # REST routes
│       └── db/             # Postgres schema & queries
├── scripts/                # Deploy & testnet setup scripts
├── docs/                   # Architecture & game mechanics docs
├── .github/                # CI workflows & issue templates
├── docker-compose.yml
├── Cargo.toml              # Rust workspace
└── README.md
```

---

## Getting Started

### Prerequisites

- [Rust](https://rustup.rs/) (stable, 1.75+)
- [Stellar CLI](https://developers.stellar.org/docs/tools/developer-tools/stellar-cli) (`stellar` v26+)
- [Node.js](https://nodejs.org/) (v20+)
- [pnpm](https://pnpm.io/) (v9+)
- [Docker & Docker Compose](https://docs.docker.com/get-docker/)
- [Freighter wallet](https://freighter.app/) (browser extension)

### 1. Clone the repository

```bash
git clone https://github.com/Ayinkx/soroban-empires.git
cd soroban-empires
```

### 2. Install dependencies

```bash
# Install Node.js dependencies (SDK + frontend + backend)
pnpm install

# Install Rust Soroban target
rustup target add wasm32-unknown-unknown
```

### 3. Start local infrastructure

```bash
docker-compose up -d
```

This starts a local PostgreSQL instance. The Soroban contracts run on Stellar testnet.

### 4. Set up testnet & deploy contracts

```bash
# Fund a testnet account and deploy all contracts
./scripts/setup-testnet.sh
```

This script will:

- Create a testnet keypair
- Fund it via Friendbot
- Build and deploy all four Soroban contracts, then connect them to each other
- Write deployed contract IDs to `.env` files

### 5. Start the backend

With Docker running, `./scripts/dev.sh` does steps 5 and 6 for you, including the database migrations. To start them by hand:

```bash
cd backend
cp .env.example .env   # fill in your contract IDs
pnpm dev
```

### 6. Start the frontend

```bash
cd frontend
pnpm dev
```

Open [http://localhost:5173](http://localhost:5173), connect Freighter, and start claiming star systems.

A production build (`pnpm build`) shows the game only when every setting in [`frontend/.env.example`](frontend/.env.example) has a value. Otherwise it shows the landing page with a notice that the game isn't online yet.

---

## Running the checks

CI runs the same commands on every push and pull request:

```bash
# Formatting and lint (repo root)
pnpm exec prettier --check .
pnpm lint

# SDK, backend and frontend unit tests + type checks (`pnpm test` in the repo root runs all three suites)
(cd sdk && pnpm test && pnpm exec tsc --noEmit && pnpm run build)
(cd backend && pnpm test && pnpm exec tsc --noEmit)
(cd frontend && pnpm run build && pnpm test && pnpm exec tsc --noEmit)

# Contracts
cargo fmt --all -- --check
cargo clippy --all-targets -- -D warnings
cargo test
cargo build --target wasm32-unknown-unknown --release
cargo audit

# Browser tests (Chromium must be installed)
(cd frontend && pnpm exec playwright install chromium)
(cd frontend && pnpm test:e2e)
```

The backend's full-stack integration test uses the Postgres in `INTEGRATION_DATABASE_URL` if that is set, or the compose service if Docker is running. Without either, it uses an in-memory Postgres.

---

## Contributing

Soroban Empires is actively looking for contributors. Whether you write Rust, TypeScript, or just want to improve documentation — there's a place for you here.

**Engineering standards we follow:**

- **TDD** — write the failing test first, then the implementation
- **SOLID principles** — Single Responsibility above all else
- **One function, one job** — every function does exactly one thing and its name must describe that thing precisely

Full details in [`docs/engineering-guidelines.md`](docs/engineering-guidelines.md)

**Good places to start:**

- [`good first issue`](https://github.com/Ayinkx/soroban-empires/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) — Beginner-friendly issues across all layers
- [`help wanted`](https://github.com/Ayinkx/soroban-empires/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22) — Larger features open for contributors
- [`contracts`](https://github.com/Ayinkx/soroban-empires/issues?q=is%3Aissue+is%3Aopen+label%3Acontracts) — Soroban/Rust issues
- [`frontend`](https://github.com/Ayinkx/soroban-empires/issues?q=is%3Aissue+is%3Aopen+label%3Afrontend) — React/TypeScript issues
- [`backend`](https://github.com/Ayinkx/soroban-empires/issues?q=is%3Aissue+is%3Aopen+label%3Abackend) — Node.js/indexer issues

Read the full [CONTRIBUTING.md](CONTRIBUTING.md) before opening a PR.

---

## Documentation

New to the project? Start here:

- **[Game Mechanics](docs/game-mechanics.md)** — How the galaxy, resources, fleets, and battles work
- **[Economy Explainer](docs/economy-explainer.md)** — Where resources come from and where they go (sources and sinks)
- **[Testnet vs Mainnet](docs/testnet-vs-mainnet.md)** — Network differences, configuration, and fees
- **[Wallet Setup Troubleshooting](docs/wallet-setup-troubleshooting.md)** — Common Freighter connection issues and fixes
- **[Engineering Guidelines](docs/engineering-guidelines.md)** — Code standards, testing, and architecture
- **[Architecture](docs/architecture.md)** — System design and contract relationships
- **[Mainnet Migration Plan](docs/mainnet-migration-plan.md)** — Roadmap to production launch

---

## Roadmap

Each open item links to an issue with the details and what "done" means. New here? Start with [#101](https://github.com/Ayinkx/soroban-empires/issues/101), [#204](https://github.com/Ayinkx/soroban-empires/issues/204) or [#208](https://github.com/Ayinkx/soroban-empires/issues/208).

### 1. Playable from start to finish on the website

- [ ] Mine resources from systems you own ([#202](https://github.com/Ayinkx/soroban-empires/issues/202))
- [ ] Deploy a fleet, so that it can move ([#203](https://github.com/Ayinkx/soroban-empires/issues/203))
- [ ] Upgrade a system ([#204](https://github.com/Ayinkx/soroban-empires/issues/204))
- [ ] Create, join and leave alliances ([#205](https://github.com/Ayinkx/soroban-empires/issues/205))
- [ ] Agree peace pacts ([#206](https://github.com/Ayinkx/soroban-empires/issues/206))
- [ ] Show notifications to players ([#101](https://github.com/Ayinkx/soroban-empires/issues/101))
- [ ] Record fleet positions in the indexer ([#207](https://github.com/Ayinkx/soroban-empires/issues/207))
- [ ] Make the light theme readable ([#208](https://github.com/Ayinkx/soroban-empires/issues/208))

### 2. Fair rules

- [ ] Attack only with a deployed fleet that is near the target ([#209](https://github.com/Ayinkx/soroban-empires/issues/209))
- [ ] Pay for claiming more than one system ([#210](https://github.com/Ayinkx/soroban-empires/issues/210))
- [ ] Stop alliance members attacking each other ([#211](https://github.com/Ayinkx/soroban-empires/issues/211))
- [ ] Make fleet upkeep compulsory ([#212](https://github.com/Ayinkx/soroban-empires/issues/212))

### 3. Provably fair battles

The plan is for battles to take their luck from [drand](https://docs.drand.love/), a public source of randomness that neither player controls and anyone can check.

- [ ] Verify drand values in a contract ([#213](https://github.com/Ayinkx/soroban-empires/issues/213))
- [ ] Split battles into two steps: attack, then resolve ([#214](https://github.com/Ayinkx/soroban-empires/issues/214))
- [ ] Support two-step battles in the SDK, indexer and website ([#215](https://github.com/Ayinkx/soroban-empires/issues/215))

### 4. Territory and alliances

- [ ] Supply lines and sieges: cut-off systems get weaker ([#216](https://github.com/Ayinkx/soroban-empires/issues/216))
- [ ] Allies help defend each other's systems ([#217](https://github.com/Ayinkx/soroban-empires/issues/217))
- [ ] A shared alliance treasury ([#218](https://github.com/Ayinkx/soroban-empires/issues/218))

### 5. Ready for mainnet

- [ ] Deploy the current contracts to testnet ([#221](https://github.com/Ayinkx/soroban-empires/issues/221))
- [ ] Upgrade contracts without losing player data ([#219](https://github.com/Ayinkx/soroban-empires/issues/219))
- [ ] Hand over the admin role safely ([#220](https://github.com/Ayinkx/soroban-empires/issues/220))
- [ ] Keep stored game data from expiring ([#35](https://github.com/Ayinkx/soroban-empires/issues/35))
- [ ] Mainnet launch — see the [Mainnet Migration Plan](docs/mainnet-migration-plan.md)

### Done

- [x] Project architecture & design
- [x] `galaxy-map` contract — core world state (types, storage, `claim_system`)
- [x] `resources` contract — resource token issuance (mint, burn, balance)
- [x] `fleet` contract — unit management
- [x] `battle` contract — combat resolution
- [x] TypeScript SDK — `SorobanEmpiresClient` RPC setup
- [x] SDK — galaxy, fleet, battle, resources modules
- [x] Backend indexer — Soroban event listener
- [x] Backend REST API — full implementation (galaxy, player, fleet, battle)
- [x] Frontend — galaxy map renderer
- [x] Frontend — fleet builder UI
- [x] Frontend — battle log & wallet integration

---

## License

[MIT](LICENSE) — free to use, fork, and build on.

---

## Acknowledgements

Built on [Stellar](https://stellar.org) and [Soroban](https://soroban.stellar.org).  
Wallet integration via [Freighter](https://freighter.app).  
This project started from [Starbound Realms](https://github.com/OlaGreat/starbound-realms) by OlaGreat, used under the MIT License.  
Inspired by the vision of a truly on-chain game economy where players own everything.
