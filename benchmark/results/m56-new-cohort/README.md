# First frozen M5.6 new-cohort evaluation

These are the original results of a single scored run on 18 novel fictional packets. Predictions are archived for eight configurations. v3 rules are the primary configuration and v2 rules are its preregistered comparator. [Report](../../../docs/m56-research.md) · [Protocol](../../../docs/m56-preregistration.md) · [Source and label seal](../../research-v3/cohort/seal.json) · [Provenance](../../research-v3/cohort/provenance.md)

At the repository root with Node `24.14.1` and the committed npm dependency lock, run:

```powershell
npm run benchmark:research-v3 -- verify benchmark/results/m56-new-cohort
```

This checks the artifact SHA-256 hashes and reproduces the metrics and ledger from saved predictions and labels on disk. [Implementation hashes](../../research-v3/implementation-freeze.json)

| File | Contents |
| --- | --- |
| [Predictions](predictions.json) and [labels](labels.json) | Parsed source lines, candidates, task decisions and frozen gold spans |
| [Metrics](metrics.json) and [error ledger](errors.jsonl) | Comparisons, material-field omissions, finding detection, and per-example errors |
| [Context decisions](context-decisions.json) | Reference scope, exact material support, and structured reasons from v3 |
| [Qwen traces](qwen-traces.jsonl), [runtime](runtime.json), [Qwen environment](qwen-runtime.json) | The original capture and local timing/resource measurements |
| [Attempt record](attempt.json) and [integrity](integrity.json) | The recorded run and checksums |

A fresh replication is a separate local run using `npm run benchmark:research-v3 -- fresh artifacts/local/m56-replication`. It requires the pinned Windows Vulkan `b12633` binary and local Qwen GGUF that were used in M5. Same-device timings and inference can vary between runs. [Local model setup and hashes](../m5-held-out/README.md#run-fresh-local-inference)
