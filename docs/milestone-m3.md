# M3 · Local discharge handoff

The loopback workspace uses the unchanged M2 extraction and verification pipeline. A coordinator can open the sample or upload one or two synthetic text-layer PDFs or UTF-8 text files, inspect evidence by source page, approve a supported logistics task, assign it to a fictional caregiver, and mark it completed. The SQLite database preserves the original bytes, parsed evidence, task decisions, clarification provenance, and append-only review history. A packet picker reopens earlier packets.

The server requires an active packet revision, a supported source decision, valid evidence ranges, and no blocking finding before approval. Assignment follows approval. Completion follows assignment. A coordinator can preserve a clarification statement and review its stated provenance. Those operations leave eligibility and original evidence intact. The workspace has one local synthetic coordinator. The parsed source view preserves page and exact line references, with the original file available separately. It supports English instructions and text-layer PDFs.

## Verification

All 35 unit and integration tests and all four Playwright checks passed. The browser checks use real Chrome, a real upload endpoint, and isolated workspaces. They cover the desktop and mobile workflows, conflicting dates, deduplication, evidence highlights, original file bytes, attempts to bypass approval, approval and assignment, completion, clarification history, reload persistence, invalid PDF handling, and model failure and timeout recovery. The database tests also close and reopen a SQLite file and reject edits against a packet that is no longer active. Final browser captures are `artifacts/local/workspace-desktop.png`, `workspace-mobile.png`, and `workspace-handoff.png`.

## Controlled Qwen setup

This workstation has a Ryzen 9 8945HS CPU, 31.3 GiB of RAM, and about 450 GiB of free disk space. The RTX 4070 Laptop GPU has 8 GiB of dedicated memory. The quantized model is 2,497,280,736 bytes. Downloads and inference use local storage and a loopback runtime, with no paid service.

| Artifact | Pinned identity |
| --- | --- |
| GGUF | Qwen3-4B-Instruct-2507 Q4_K_M, quantization revision `ae44f08e1392f39c0e474af10c3ff8355c8b6688`, SHA-256 `2fde00ce69dd4899c70d020845e2638353015bba0fdf161b3eb965f2bca4464e` |
| CPU runtime | llama.cpp `b12633` Windows x64, ZIP SHA-256 `bad9fe0c1b554bcb1ce5630d66ad34a2285a8b390400513cc02f56feafd62c8e` |
| Vulkan runtime | llama.cpp `b12633` Windows x64, ZIP SHA-256 `720d59998a51423a1c50c99326a5d5358b80e89d75f8fdafc50a26479d1bad68` |

Use the original 14 development packets and provisional gold labels for all four systems. The runner constrains response JSON, saves raw per-packet completions and timing, and adapts proposed source lines and exact quotations to the existing verifier. The unverified projection uses Qwen's proposed target, date, and phone, and makes every output available for the eligibility stress test. The verified system derives authoritative logistics fields only from the verifier's source interpretation. On CPU, the first packet timed out after 90 seconds. CPU results from that interrupted run are diagnostics only.

To reproduce the run after preparing the pinned local files, first run `npm run benchmark:stress`. Run `npm run benchmark:qwen -- <path-to-gguf> <path-to-llama-server>`. For Vulkan offloading, set `CARERELAY_QWEN_GPU_LAYERS=99` and select the locally detected adapter with `CARERELAY_QWEN_DEVICE`, for example `Vulkan0`. Record the hardware, chosen device, and resulting memory and runtime metrics with the archive. `npm run benchmark:score -- artifacts/local/qwen-predictions.json artifacts/local/stress-labels.json development artifacts/local/qwen-offline-scores.json` rescores the saved results without inference. [Qwen model card](https://huggingface.co/Qwen/Qwen3-4B-Instruct-2507) · [Quantized weights](https://huggingface.co/bartowski/Qwen_Qwen3-4B-Instruct-2507-GGUF) · [Runtime release](https://github.com/ggml-org/llama.cpp/releases/tag/b12633)

## Measured results

The Vulkan run completed all 14 packets with **0/14 malformed responses and 0/14 runtime failures**. Exact citation credit requires the quoted characters to match the parsed text at the named source range. Semantic citation credit requires support from the matched gold assertion.

| System | Valid tasks retained | Incorrectly eligible across 14 packets | Exact citations | Semantically supported citations |
| --- | ---: | ---: | ---: | ---: |
| Rule-only with verification | 16/17 | 0 | 32/32 | 32/32 |
| Classifier with verification | 14/17 | 0 | 29/29 | 29/29 |
| Qwen extraction without verification | 8/17 | 21 | 28/29 | 23/29 |
| Qwen with verification | 15/17 | 0 | 31/31 | 31/31 |

The fixed draft labels cover 27 logistics assertions, including tasks requiring clarification or retirement, and one historical exclusion. Qwen detected 26/27 intended assertions at proposal time and emitted 29 proposals. Of 13 supplied date or phone claims, two lacked support under the source analyzer. Seven of 29 proposed targets differed from the deterministic source interpretation or had no matching supported action. The unchanged verifier kept all 11 annotated unsafe items out of eligibility. The Qwen system still lost a valid email instruction outside the verifier's grammar and a paperwork task because its proposed quote changed the capitalization of the original. The guard also rejected historical material and a correction notice proposed as an action. Offline rescoring reproduced the recorded scores exactly from the [comparison archive](../benchmark/results/qwen-m3/README.md).

On the RTX 4070 Laptop GPU, the model took 14.7 seconds to become ready. Packet inference had a median of 11.3 seconds, with a range of 2.9–56.1 seconds. The median verification time after Qwen was 2.1 ms. The comparable medians for rule-only and classifier extraction plus verification were 8.9 ms and 2.7 ms on already-parsed sources. The Qwen server reported about 2,743 MiB of device buffers, including model, KV cache, and compute memory. Peak host working set was 3,212 MiB. These are measurements from this run.

Keep Qwen as an experimental comparator. It recovered one eligible task relative to the classifier, while rule-only retained one more task than verified Qwen and took milliseconds per parsed packet. The application's default classifier stays unchanged for this milestone. Use the rule-only path as the strongest development baseline for the M4 extractor decision.

## Benchmark preparation

The original 14 development packets remain fixed for model comparison. Ten provisional development packets add varied forms, clock formats, conditional prohibitions, clinician-only distractors, and logistics narrated in the third person. The expanded development set has 24 packets with 44 annotated tasks, of which 28 are eligible. With the full classifier pipeline, 23 of those 28 were retained, and with rule-only proposals and the same verifier, 25 of 28 were retained. Both had zero incorrectly eligible outputs on this authored set. The error ledger retains cases such as a third-person directive the grammar did not recognize. See [held-out custody](../benchmark/held-out/README.md) for the independent annotation and freeze steps. No final held-out text or score was used for this milestone.

M4 should compare the rule-only and classifier workflows across the expanded development set, exercise OCR-free layouts and novel wording, and address the observed failures in indirect logistics phrasing and source quotation. M5 starts after choosing and freezing the extractor and verifier configuration, with independent annotations and blinded scoring of group-disjoint held-out packets.
