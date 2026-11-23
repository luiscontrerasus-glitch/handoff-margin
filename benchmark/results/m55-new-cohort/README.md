# Frozen v2 comparison on the new synthetic cohort

This archive records the first scored run on 16 new packets. The v2 engine, Qwen configuration, source bytes and labels were committed before inference. The labels were source-audited by Codex in successive stages and have provisional status. [Protocol](../../../docs/m55-protocol.md) · [Configuration](../../research-v2/implementation-freeze.json) · [Source and label seal](../../research-v2/new-cohort/seal.json) · [Provenance](../../research-v2/new-cohort/provenance.md)

| File | Contents |
| --- | --- |
| [Predictions](predictions.json) | All seven configurations for every packet with parsed evidence |
| [Labels](labels.json) | Frozen scored assertions and exact evidence references |
| [Metrics](metrics.json), [error ledger](errors.jsonl) | Raw metrics and per-example errors |
| [Field proofs](field-proofs.json) | Exact action and material field support for v2 outputs |
| [Qwen traces](qwen-traces.jsonl), [runtime](runtime.json), [Qwen environment](qwen-runtime.json) | Raw local model outputs, latency, and resources |
| [Attempt](attempt.json), [integrity](integrity.json) | Original execution attempt and SHA-256 file digests |

Use Node.js `24.14.1` with the repository's npm lockfile. The command checks digests and reproduces the scores and error ledger without model inference.

```powershell
npm run benchmark:research-v2 -- verify benchmark/results/m55-new-cohort
```

A fresh replication needs the pinned Windows Vulkan llama.cpp executable and GGUF described in the [M5 Qwen setup](../m5-held-out/README.md#run-fresh-local-inference). Set up the local files before invoking `npm run benchmark:research-v2 -- fresh artifacts/local/m55-new-replication`. The code checks model and executable hashes and sends prompts only to localhost. A replication writes to a new directory and may have different inference timings or outputs. [Research report](../../../docs/m55-investigation.md)
