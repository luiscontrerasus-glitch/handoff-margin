# M5 held-out evaluation archive

This archive contains the original scored run for 30 fictional packets. The source and gold-label seal preceded inference. The primary configuration is the frozen M4 rule extractor and deterministic verifier at `78528925dbb5be514e8576bf0caa60903207269b`. See the [protocol](../../../docs/m5-preregistration.md), [research report](../../../docs/research-m5.md), and [label provenance and annotations](../../held-out/provenance.md).

## Reproduce scores offline

Use this repository checkout with Node.js `24.14.1` and the committed npm dependency lock. Install the dependencies with `npm ci` if needed. From the repository root run:

```powershell
npm run benchmark:verify-held-out
```

The command checks the sealed gold and source byte digests, then rescores the original predictions and reproduces the metrics, 10,000-draw family bootstrap analysis, and error ledger. After dependencies are installed, this step uses only local files and does not require Qwen, a running inference server, or an API key. The [plot script](../../../scripts/plot-held-out.py) regenerates the research figure from the archived analysis with Python and Matplotlib.

## Run fresh local inference

The captured and scored comparison is the original result. A new run is a separate replication. It uses the sealed synthetic documents in `benchmark/held-out` and writes to a new directory. On Windows, use the pinned Vulkan llama.cpp `b12633` binary and the pinned Qwen3-4B-Instruct-2507 Q4_K_M GGUF. The script checks the executable and model digests and uses localhost on a GPU supporting the configured Vulkan device. Paths default to `artifacts/local/model-lab/` and can be supplied as the next two arguments. Node, dependencies, exact prompt, hashes and decoding settings are in the [configuration](configuration.json). [Quantized weights](https://huggingface.co/bartowski/Qwen_Qwen3-4B-Instruct-2507-GGUF) · [Runtime release](https://github.com/ggml-org/llama.cpp/releases/tag/b12633)

```powershell
npm run benchmark:held-out -- capture artifacts/local/m5-replication
npm run benchmark:held-out -- score artifacts/local/m5-replication
npm run benchmark:verify-held-out -- artifacts/local/m5-replication
```

Fresh model inference and timing can vary with the local runtime, GPU and system state. The paired Qwen projections always share a single capture. See the [attempt record](../../../docs/research-m5.md#execution-and-reproducibility) for the original run.

| Files | Contents |
| --- | --- |
| [Configuration](configuration.json), [seal](seal.json) | Immutable algorithm, comparator, environment and source-label pins |
| [Corpus](corpus.json), [sources](sources.json), [overlap](source-overlap.json) | Manifest, complete original source bytes, and split audit |
| [Labels](labels.json), [provenance](label-provenance.md) | Provisional reference tasks, passages, and source-based annotation procedure |
| [Predictions](predictions.json), [Qwen capture](qwen-capture.json), [reattachments](quote-reattachments.json) | Per-system proposals, verified decisions, raw Qwen outputs, and source citation recovery |
| [Metrics](metrics.json), [analysis](analysis.json), [errors](errors.jsonl) | Raw counts, scenario-family uncertainty, and example-level error records |
| [Runtime](runtime.json), [capture receipt](capture-attempt.json), [scoring receipt](scoring-attempt.json), [integrity](integrity.json) | Latency, resource use, attempt timestamps, and SHA-256 checksums |
