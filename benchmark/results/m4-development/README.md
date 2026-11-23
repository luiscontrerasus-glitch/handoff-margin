# M4 development benchmark archive

The five systems ran against the same 24 synthetic development packets. The reference labels are provisional and developer-reviewed. The audit records source references and rationale for each packet. [Label audit](../../development/audit-v2.json)

From the repository root, run `npm run benchmark:development` to regenerate the evaluation offline in `artifacts/local/m4-development`. The runner uses the archived Qwen capture, which contains 14 matched M3 responses and 10 new local responses from the pinned model. The online service and model weights are unnecessary for offline scoring. [Qwen capture](../../development/qwen-m4-capture.json)

Run `npm run benchmark:verify-development` to check the saved files against their SHA-256 digests and byte counts, then recompute the five systems’ metrics and the error ledger from saved labels and predictions. To verify a regenerated archive, pass `-- artifacts/local/m4-development`. Fresh timing measurements will vary.

| File | Contents |
| --- | --- |
| [Configuration](configuration.json) | System settings, implementation and dependency pins, and Qwen inference configuration |
| [Corpus](corpus.json) | Scenario identifiers, source-template families, and document digests |
| [Labels](labels.json) | Expected tasks, clarification findings, exclusions, and exact source spans |
| [Predictions](predictions.json) | Per-packet proposals, evidence, verification decisions, and outcomes |
| [Metrics](metrics.json) | Raw numerators and denominators, retention, citation quality, and paired eligibility interventions |
| [Error ledger](errors.jsonl) | One diagnostic record per line with source evidence and linked decisions |
| [Runtime](runtime.json) | Local inference and evaluator latency, resources, and environment |
| [Quote reattachments](quote-reattachments.json) | Original Qwen citation and the recovered source reference |
| [Integrity](integrity.json) | SHA-256 digests and byte counts for the eight data files |

The milestone report describes the definitions, results, failure modes, and proposed freeze. [M4 report](../../../docs/milestone-m4.md) · [M5 proposal](../../../docs/m5-freeze-proposal.md)
