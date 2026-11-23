# v3 post-hoc comparison on exposed M5.5

This archive uses the previously inspected 16-packet M5.5 cohort and its unchanged labels. The six prior baselines reuse their original predictions and raw Qwen capture. The new deterministic and Qwen-assisted v3 configurations were applied to the same parsed sources. These results were used during development. [Metrics](metrics.json) · [Context decisions](context-decisions.json) · [Error ledger](errors.jsonl)

Use the repository's npm lock with Node.js `24.14.1`.

```powershell
npm run benchmark:research-v3 -- verify benchmark/results/m56-exposed
npm run benchmark:research-v3 -- exposed artifacts/local/m56-exposed-replay
```

The replay writes new deterministic predictions, timing and aggregate reports to a new directory and requires no model server. [Research report](../../../docs/m56-research.md)
