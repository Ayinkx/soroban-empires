# Contract Size and Resource Costs

## WASM size

```bash
./scripts/benchmark-resources.sh
```

This builds each contract in release mode and prints the size of its WASM file. It fails if a contract does not build.

## CPU, memory and ledger costs

These depend on what is stored on-chain, so they have to be simulated against a deployment. After `./scripts/setup-testnet.sh`, add `--send=no --cost` to an invocation to simulate it without submitting it:

```bash
stellar contract invoke --id <CONTRACT_ID> --source <IDENTITY> --network testnet \
  --send=no --cost -- get_system --system_id 0
```

No measured baselines are recorded yet. When adding them, note the commit, the grid size and the exact call, so that others can repeat the measurement.
