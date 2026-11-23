# CareRelay M5.5 · Failure investigation and v2

The original M5 experiment at `01cba54` measured a real failure. Its rules retained 1/35 eligible tasks on a new synthetic cohort after retaining 28/28 on M4 development. The original frozen implementation, source documents, labels, predictions, metrics and report are unchanged. This document distinguishes diagnosis on the exposed M5 cohort, v2 development results on that same cohort, and the first frozen v2 run on newly authored sources. [Original M5 report](research-m5.md)

## Where the M5 tasks were lost

All 30 M5 packets parsed. The audit reconstructed each gold task and the associated exact parsed text, original candidate spans, rule index, matching output, material fields, decisions and scoring. The ledger has 260 entries, one per gold assertion per original configuration. It includes blocked and retired tasks as well as gold-ready ones. The table classifies the first decisive loss for each of the 35 gold-ready tasks. [Gold stage ledger](../benchmark/results/m55-audit/gold-stage-ledger.jsonl) · [Audit counts](../benchmark/results/m55-audit/summary.json)

| Frozen verified configuration | Extractor omission | Wrong action kind | Rejected matching proposals | Material association | Cancellation or replacement scope | Retained |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Rules | 29 | 0 | 0 | 4 | 1 | 1 |
| Original classifier | 15 | 1 | 13 | 4 | 1 | 1 |
| Qwen | 2 | 5 | 22 | 4 | 1 | 1 |
| M5 hybrid | 12 | 1 | 16 | 4 | 1 | 1 |

The rules relied on a narrow target vocabulary and directive grammar. They omitted a plain family-pass printing request, a cart collection, and a compound print-and-carry instruction. The model candidates supplied some of those missing positive cues. The verifier still required every supported positive action to be recognized by the same rule index. For Qwen, 22/35 gold-ready assertions reached the gate as matching proposals and were rejected there. Consequently all four verified systems converged on the same endpoint results. The unverified projection also had target identity errors, broken source links, and four wrong conditional eligibility decisions. A flattened two-line quotation failed exact source resolution. The audit found no ready-task collapse attributable to merging or parser failure.

The original replacement resolver failed to recognize the explicit withdrawal of April 6 in `m5-26`. It treated April 6 and April 7 as simultaneously live and withheld the otherwise valid April 7 action. In other cases it withheld an old action through generic authority ambiguity even when cancellation or supersession could have been labeled explicitly. No scheduling note acquired precedence merely from being printed later.

### The four incorrect eligibility decisions

| Source packet | Explicit time missing from the emitted appointment |
| --- | --- |
| `m5-01`, Willow Desk | `09:20` |
| `m5-08`, LAKE-19 | `10:40` |
| `m5-16`, ELM-31 | `10:30` |
| `m5-16`, ELM-32 | `15:40` |

In each case the source wrote the appointment time as a separate field adjacent to the action and location. The frozen local field parser accepted date, location and prerequisites, then stopped when it reached `Time`. Inline time parsing did not help. All candidate contracts passed only a date and phone, and the verifier did not separately check that every relevant material source field had been represented. Exact action and location spans sufficed for `source_supported`. The final ready object had a null time and lacked the time citation. A coordinator copying that object could lose an explicit arrival slot. These were actual benchmark eligibility errors, even though every citation the system did emit was exact.

### Evaluator and annotation audit

The frozen proposal scorer can count one occurrence toward several gold assertions when the same action kind shares an accepted anchor. The final task matcher finds a maximum-cardinality pairing, but its greedy field/citation priority can choose a weaker full pairing than a global assignment. A separate maximum-weight one-to-one diagnostic found **no change** to retained, wrong-ready, strict match or proposal counts on any of the five archived M5 systems. These latent defects therefore do not explain M5. The diagnostic and original scorer remain reproducible independently.

The source audit found six explicit paperwork recipients annotated as null destinations. The historical scorer treats null as a meaningful value and counts a correctly populated destination as a mismatch. We ran a separate source-audited sensitivity analysis that changes only six destination assertions in memory. It leaves the four verified M5 eligibility errors and 1/35 retained unchanged. The alternate unverified Qwen diagnostic is 15/35 retained and 35 incorrect eligibility outputs, versus 17/35 and 33 under original labels. Neither analysis changes the preserved original M5 scores. [Recipient audit](../benchmark/research-v2/m5-recipient-audit.json)

## v2 design and application

An action proof carries the parsed instruction, exact source spans, optional visit identity, and execution constraints. The extractor recognizes typed wording and common layout variants, including limited multi-line actions and a grounded shared-object compound. A field linker binds date, time, phone and destination by neighboring scope, an exact visit identifier, or an explicitly named contact. Source digests and offsets remain attached. Each emitted material value has a stored source proof. A placeholder, an ambiguous association, an unsupported timing qualifier, or an unresolved prerequisite creates a review hold. Corrections and cancellations use explicit identity and scope. Conflicts, withdrawn instructions, and unsupported model proposals remain visible in the audit.

Optional Qwen proposals pass an exact resolved citation, action-kind and target check against richer evidence patterns. Model suggestions can activate a verified pattern outside deterministic proposal discovery. They supply no authoritative execution detail. A disputed supplied date or phone is retained as a rejected claim and linked to a hold when the underlying action matches. The completeness ablation deliberately bypasses missing and unlinked constraint holds in the research runner. It is excluded from the application.

The existing preview uses the frozen M5 pipeline by default. Start the optional CPU-only v2 preview with `$env:CARERELAY_EXPERIMENTAL_V2 = '1'` followed by `npm run preview:review` in PowerShell. The source panel identifies v2 on new packets. The existing SQLite workflow requires evidence, a supported ready decision, no linked blocker, and an explicit human approval before assignment. The experimental browser test exercises both a held appointment and the complete upload, evidence review, clarification, approval, assignment, completion and reload workflow. The hybrid requires a separate local Qwen research run.

## Post-hoc development on exposed M5

These numbers use the original M5 gold unchanged and reuse the saved local Qwen outputs. The v2 algorithms were developed after inspecting this cohort. This table measures development progress.

| Configuration | Eligible tasks retained | Incorrectly eligible across 30 | Explicitly false blocked | Ready omissions | Exact / semantic citations |
| --- | ---: | ---: | ---: | ---: | --- |
| Frozen rules | 1/35 | 4 | 1 | 29 | 28/28 · 28/28 |
| Frozen classifier | 1/35 | 4 | 1 | 29 | 28/28 · 28/28 |
| Frozen Qwen alone | 17/35 | 33 | 0 | 9 | 49/50 · 39/50 |
| Frozen Qwen verified | 1/35 | 4 | 1 | 29 | 28/28 · 28/28 |
| v2 rules | 30/35 | 1 | 0 | 4 | 80/80 · 78/80 |
| v2 hybrid | 31/35 | 3 | 0 | 1 | 83/83 · 81/83 |
| v2 hybrid without completeness | 31/35 | 6 | 0 | 1 | 83/83 · 81/83 |

Under original labels v2 hybrid recovered all six ready appointment times it was expected to carry, including the four original errors. The three wrong-ready classifications under that rubric are the explicitly named submission destinations described above. The sensitivity analysis changes hybrid to 34/35 retained and zero wrong-ready, rules to 31/35 and zero, and the no-completeness ablation to 34/35 and three. The one remaining hybrid omission was the indirect Granite Intake scheduling request. This comparison shows the cost of removing completeness and the material effect of annotation policy. [Development tables](../benchmark/results/m55-development/metrics.json) · [Sensitivity](../benchmark/results/m55-development/recipient-sensitivity.json)

On the workstation, v2 rules took a median 0.40 ms per already parsed packet. The v2 hybrid used 1.35 ms for its local processing of a saved Qwen response. The archived Qwen capture took 5.65 s at the median. The frozen M5 rules and classifier had medians of 0.42 ms and 0.34 ms including verification. These timing comparisons use one observed run per configuration. [Development runtime](../benchmark/results/m55-development/runtime.json)

## First frozen v2 run on new synthetic sources

The v2 implementation and protocol were pinned at `553a43c`. The final input sources were committed before labels, and the labels were sealed at `9b18080`. All 16 packets and 22 documents passed input parsing. The cohort contains 32 task assertions, of which 20 are ready and 12 are held or retired. It also contains 10 annotated findings. There were zero exact or normalized duplicates across the prior sets. Maximum nearest overlaps were 0.030 at packet level and 0.040 at document level. The author reviewed scenarios at the source level and revised two potential overlaps before annotation. Codex performed source authoring and source-only label auditing in separate stages. There was no independent human reviewer. [Cohort provenance and audit](../benchmark/research-v2/new-cohort/provenance.md)

| Configuration | Eligible tasks retained | Incorrectly eligible, raw / per 100 packets | Packets affected | Valid tasks explicitly blocked | Ready omissions |
| --- | ---: | ---: | ---: | ---: | ---: |
| Frozen rules | 5/20 | 4 / 25.0 | 4/16 | 0/20 | 14 |
| Frozen classifier | 5/20 | 4 / 25.0 | 4/16 | 0/20 | 14 |
| Frozen Qwen alone | 9/20 | 26 / 162.5 | 15/16 | 0/20 | 4 |
| Frozen Qwen verified | 5/20 | 4 / 25.0 | 4/16 | 0/20 | 14 |
| v2 rules | 18/20 | 5 / 31.25 | 4/16 | 0/20 | 2 |
| v2 hybrid | 18/20 | 5 / 31.25 | 4/16 | 0/20 | 2 |
| v2 hybrid without completeness | 18/20 | 7 / 43.75 | 6/16 | 0/20 | 2 |

**v2 improved retention and missed the preregistered advancement criterion.** It retained 13 additional eligible tasks and produced one additional wrong-ready event relative to frozen rules. The observed number of affected packets was four for both. The fraction of emitted ready tasks classified incorrectly fell from 4/9 to 5/23. The preregistered raw event count still increased. v2 emitted all three correct ready appointment times and no wrong-ready v2 event involved a changed or omitted clock. The completeness ablation incorrectly released the ambiguous Saffron Link time window and a Finery Lane appointment with no usable date. It gained no valid retention.

Qwen increased raw proposal recall from 29/32 in v2 rules to 31/32 in v2 hybrid, without changing final coverage or wrong-ready counts. Both v2 configurations had 29/29 task identity matches, 29/32 task recall, 44/44 exact citations, and 43/44 semantically supported citations. Among the 10 gold-ready tasks with annotated material fields, nine were emitted ready and all nine had matching fields. The frozen rules had 12/32 proposal recall and 16/16 exact and supported citations on the much smaller output. v2 captured the time conflict, scoped clock replacement, and one of two prerequisites. It classified an ambiguous arrival window as a missing time while still withholding it. Per-category findings, precision, recall, and the 352-row ledger are archived. [New cohort results](../benchmark/results/m55-new-cohort/README.md)

| Remaining v2 failure | What failed |
| --- | --- |
| `v2n-11` pickup with unassigned venue | The placeholder “awaiting assignment” passed the location syntax and was displayed as a concrete destination. |
| `v2n-12` cancelled appointment | The cancellation names the appointment, but it has no visit identifier. v2’s notice parser ignored it and issued the old task as ready. |
| `v2n-13` one certificate, two destinations | Both papers explicitly apply to one submission. v2’s conflict rules did not compare the two unkeyed paperwork destinations, creating two wrong-ready events. |
| `v2n-15` unresolved third-party clearance | The pickup and custody register share F-61. v2 did not bind the pending clearance to the pickup and marked the action ready. |
| `v2n-06` compound with separate objects | v2 omitted both valid acts in a print-and-submit bullet. The supported compound pattern requires an explicit shared object. |

The single application of the frozen protocol made 16 local Qwen requests with zero runtime or schema failures. It preserved the original predictions before offline verification. Median latency was 9.21 s for Qwen inference, 0.22 ms for v2 rules, and 0.56 ms for hybrid processing of the response. The local Qwen process peaked at 3,561 MiB of host working set and reported about 2,743 MiB of Vulkan device buffers. The harness verifies archive SHA-256 hashes and reproduces all seven systems and the ledger offline. The original M5 runtime and archive checks still pass. [Runtime](../benchmark/results/m55-new-cohort/runtime.json) · [Attempt record](../benchmark/results/m55-new-cohort/attempt.json)

## Readiness and schedule through December 4, 2026

Keep v2 opt-in. It completed a frozen synthetic evaluation and the real browser workflow, with 53 automated tests and five Chrome tests passing. The remaining wrong-ready decisions make it inappropriate to promote as a safer default. The synthetic sample and developer-reviewed labels also limit generalization. A new version needs an untouched cohort, with independent annotations and separate adjudication if available. This result supports continued research into an inspectable logistics workflow. It provides no clinical validation or evidence about actual patient outcomes.

| Dates | Work and decision |
| --- | --- |
| Nov 23–25 | Review the original M5 collapse and the v2 coverage gains together. Decide whether a narrow v2.1 is worth pursuing. Prioritize placeholder classification, uniquely named cancellations, conflicting recipients, and cross-document prerequisites over new features. |
| Nov 26–29 | If pursuing v2.1, implement and test on exposed development material, then freeze before using a fresh independently reviewed cohort. If reviewer time or a new cohort is unavailable, use the archived v2 results as the submission evidence. |
| Nov 30–Dec 2 | Prepare a separate fictional demo packet and a short methods narrative. Begin final video or interface polish only after project-owner review of the evidence and a go decision. |
| Dec 3–4 | Recheck offline replay and browser workflow, verify the final claims against archives, and reserve time for owner approval ahead of the December 4 deadline at 11:45 PM EST. |
