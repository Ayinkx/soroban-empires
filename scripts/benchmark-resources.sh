#!/usr/bin/env bash
#
# Builds every contract in release mode and prints the size of its WASM file.
# Exits non-zero if a contract fails to build. docs/RESOURCE_COSTS.md explains
# how to measure CPU, memory and ledger costs, which need a deployed contract.
#
# Usage: ./scripts/benchmark-resources.sh

set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="wasm32-unknown-unknown"
CONTRACTS=(galaxy-map resources fleet battle)

cd "$PROJECT_ROOT"

# The contracts share one Cargo workspace, so they all build into the same folder.
WASM_DIR="${CARGO_TARGET_DIR:-$PROJECT_ROOT/target}/$TARGET/release"

for contract in "${CONTRACTS[@]}"; do
  cargo build --quiet --release --target "$TARGET" -p "$contract"
  wasm="$WASM_DIR/${contract//-/_}.wasm"
  printf '%-12s %8d bytes\n' "$contract" "$(wc -c < "$wasm")"
done
