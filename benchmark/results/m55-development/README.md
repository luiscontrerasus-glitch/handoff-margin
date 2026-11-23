# Post-hoc development comparison on exposed M5

These 30 packets were examined while developing v2. All configurations share the original M5 documents. The four frozen baselines reuse their archived predictions and Qwen responses. A separate six-recipient annotation sensitivity is available alongside the unchanged-label scores. [Metrics](metrics.json) · [Sensitivity](recipient-sensitivity.json) · [Error ledger](errors.jsonl) · [Field proofs](field-proofs.json)

Use Node.js `24.14.1` with the repository's npm lockfile. Offline commands from the repository root:

```powershell
npm run benchmark:research-v2 -- verify benchmark/results/m55-development
npm run benchmark:research-v2 -- development artifacts/local/m55-replication
npm run benchmark:research-v2 -- verify artifacts/local/m55-replication
```

The first command reproduces saved metrics and the error ledger. The optional regeneration replays archived Qwen responses and runs current frozen v2 code, with fresh CPU timing. Use a new output directory for each regeneration. [Investigation](../../../docs/m55-investigation.md)
