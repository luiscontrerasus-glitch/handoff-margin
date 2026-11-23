# M3 local model comparison archive

This archive contains the original 14 fictional development packets, their provisional labels, four systems' saved predictions, and the Qwen model responses, measurements, and per-packet errors. The deterministic verifier is the M2 version. The model and runtime binaries are separate local inputs. See the [M3 report](../../../docs/milestone-m3.md) for setup and interpretation.

With the repository dependencies installed, rescore these archived predictions without model inference or network access.

```sh
npm run benchmark:score -- benchmark/results/qwen-m3/predictions.json benchmark/results/qwen-m3/labels.json development artifacts/local/qwen-offline-scores.json
```

The `systems` array in the offline report reproduces the same metrics, denominators, and error ledger as `report.json`. Runtime metadata and raw model responses were captured once during the experiment. The labels have provisional review status and the archive is development evidence.
