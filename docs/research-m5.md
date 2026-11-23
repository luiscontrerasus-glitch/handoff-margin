# CareRelay · Source-grounded discharge logistics

## Problem and research question

Family caregivers need to turn discharge paperwork into a set of actions they can review and coordinate. A scheduling note may override a date, two documents may name different destinations, and a live instruction may sit beside a completed action. CareRelay asks whether a bounded, source-grounded pipeline can recover useful logistics while keeping unsupported or unresolved tasks out of the review-ready queue.

M5 tests whether the frozen rules and verifier retain at least as many correct, eligible tasks as the original local classifier, with zero observed incorrect eligibility events. The five-system comparison also isolates the effect of applying verification to a fixed set of Qwen proposals.

## System and verification

```mermaid
flowchart LR
    A[TXT or selectable-text PDF] --> B[Parsed lines, original byte digest and offsets]
    B --> C[Rule candidates]
    B --> D[Source context and reconciliation]
    C --> E[Deterministic evidence verification]
    D --> E
    E --> F[Source-linked task review]
    E --> G[Clarify, cancelled or superseded]
    F --> H[Human approval]
    H --> I[Caregiver assignment and completion]
```

The parser preserves page and line identity. Candidate evidence names a document digest and exact character range. Verification resolves that range, checks that the source contains the proposed action kind and target, and links logistical fields. Explicit visit identifiers and scoped field labels establish context. Reconciliation checks conflicts, cancellations, replacements and prerequisites. The workspace requires human approval before assignment. When evidence remains ambiguous, a reviewer can record clarification provenance while the original held decision stays intact.

Exact text provides auditable provenance. Semantic checking determines whether that passage supports an action and its material details. Both depend on how the frozen grammar and context linker interpret the source. The same grammar supplies positive rules and verifies positive model proposals, which limits the extra coverage a model can unlock without a separate verification path. [Frozen configuration](../benchmark/freeze/m5-v1.json) · [Implementation baseline](milestone-m4.md)

## Corpus and protocol

The held-out set consists of 30 original fictional packets, 38 documents, 15 scenario families, and 38 document-template families. The 29 TXT files and nine PDFs exercise positioned labels, multiple pages, wrapped clauses, numbering, headers and varied wording. Instructions cover appointments, paperwork and equipment. Difficult cases include an explicitly withdrawn visit beside a different live visit, phone and location conflicts, incomplete execution details, hidden prerequisites, supersession, and past or optional activity. Four packets contain no task assertion. In six more packets, all tasks require clarification or another hold.

Codex, acting as the development agent, authored the sources, drafted labels from sealed sources and then audited the labels before predictions. The final reference contains 52 task assertions, including 35 eligible tasks, 15 findings, and 14 exclusions. All labels are provisional. No human reviewer independently annotated the set and no clinician validated it. The audit and exact reference spans allow separate review later. Metadata and file hashes were checked before test text was displayed. Normalized text hashes and three-word overlap were checked against development, with additional source-level review for similar scenarios. Two source-stage revisions address potential overlap found before inference. The original bytes were kept in Git. [Provenance and audit](../benchmark/held-out/provenance.md) · [Protocol](m5-preregistration.md)

| System | Frozen configuration |
| --- | --- |
| Rules + verification | M4 indexed logistics rules and deterministic verifier at `78528925dbb5be514e8576bf0caa60903207269b` |
| Original classifier + verification | `local-softmax-v1`, 49 fixed training examples, shared verifier |
| Qwen alone | Qwen3-4B-Instruct-2507, pinned Q4_K_M weights and constrained JSON, model output treated as eligible for comparison |
| Qwen + verification | The same Qwen completions, M4 source reattachment and shared verifier |
| Hybrid + verification | Rules plus normalized classifier candidates, duplicate coalescing, shared verifier and a hold for model disputes |

Proposal metrics match the action kind and source anchor. Final task matching also uses the entity and visit ID where applicable, with strict scores requiring exact citations that cover the annotated evidence and correct material fields. Eligible retention counts supported, fully grounded tasks with gold-ready status. The other primary endpoint counts each emitted ready task that is unsupported or unresolved against the gold. Counts can exceed one per packet. Error classification separates omitted tasks, unnecessary blocks, wrong eligibility, and extra proposals rejected by the gate. Bootstrap intervals use 10,000 paired draws over the 15 scenario families with seed `20261122`. These intervals describe variation across the constructed synthetic families. [Scoring and denominators](m5-preregistration.md#outcomes-and-terms)

## Results

**The frozen primary missed its advancement criterion.** Rules fell from 28/28 eligible tasks retained on development to 1/35 held out. All four verified systems shared the same held-out final outputs under the endpoint measures, with four incorrect eligibility decisions across three packets and one unnecessarily withheld valid task. Rule-only tied the original classifier on both co-primary outcomes. The paired difference and its bootstrap interval were zero for each endpoint.

| System | Development retained | Held-out eligible proposals | Held-out retained | Held-out false blocks | Held-out incorrect eligibility, events / packets | Events per 100 packets | Packets affected |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Rules + verification | 28/28 | 6/35 | 1/35 | 1/35 | 4/30 | 13.3 | 3/30 |
| Original classifier + verification | 25/28 | 19/35 | 1/35 | 1/35 | 4/30 | 13.3 | 3/30 |
| Qwen alone | 13/28 | 28/35 | 17/35 | 0/35 | 33/30 | 110.0 | 23/30 |
| Qwen + verification | 27/28 | 28/35 | 1/35 | 1/35 | 4/30 | 13.3 | 3/30 |
| Hybrid + verification | 28/28 | 22/35 | 1/35 | 1/35 | 4/30 | 13.3 | 3/30 |

On development, the verified systems each had zero wrong eligibility events across 24 packets. Qwen alone had 35 events across 24 packets, or 145.8 per 100. On held-out sources it retained more eligible tasks than any verified system, while still producing an incorrect ready assertion on most packets. Its projection exposes model-proposed targets, dates and phones. Location and time are outside that prompt schema, so missing those fields contributes to strict handoff errors. The verified projection derives material details from source and applies the same rules as the other verified systems.

![Five systems compared on eligible retention and incorrect eligibility, with descriptive 95% scenario-family bootstrap intervals](figures/m5-coverage-eligibility.svg)

For each verified system, held-out retention was 2.9% with a descriptive 95% interval of 0.0%–9.4%. Wrong eligibility was 13.3 per 100 packets with an interval of 0–30. For Qwen alone, retention was 48.6% (36.4%–63.0%) and wrong eligibility was 110.0 per 100 (73.3–143.3). On the 10 packets with no eligible task, the verified systems made zero readiness errors. Qwen alone made seven across five of those 10. [Full metrics](../benchmark/results/m5-held-out/metrics.json) · [Bootstrap and slice results](../benchmark/results/m5-held-out/analysis.json)

### Proposals, grounding and findings

| System | Proposal precision | Proposal recall | Task precision | Task recall | Strict task P / R | Exact citations | Semantically supported citations |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Rules + verification | 14/14 | 14/52 | 14/14 | 14/52 | 7/14 · 7/52 | 28/28 | 28/28 |
| Original classifier + verification | 31/31 | 31/52 | 14/14 | 14/52 | 7/14 · 7/52 | 28/28 | 28/28 |
| Qwen alone | 43/50 | 43/52 | 41/50 | 41/52 | 22/50 · 22/52 | 49/50 | 39/50 |
| Qwen + verification | 43/50 | 43/52 | 14/14 | 14/52 | 7/14 · 7/52 | 28/28 | 28/28 |
| Hybrid + verification | 35/35 | 35/52 | 14/14 | 14/52 | 7/14 · 7/52 | 28/28 | 28/28 |

Each verified system detected 2/3 contradictions with 2/3 precision. It missed both cancellation findings (0/2), both supersession findings (0/2), all missing-detail findings (0/3) and all prerequisite findings (0/5). Three authority ambiguity findings and one date contradiction were unmatched. Some affected instructions were still held for clarification. Qwen's ungated projection emits no findings. Finding precision is undefined for a category with no predictions.

On the fixed Qwen capture, the verifier withheld 28 of 33 incorrect draft eligibility decisions and corrected or merged one. Four remained. This is a reduction in the benchmark error proxy alongside a fall in retained eligible tasks from 17 to one. For the rules, classifier and hybrid simulations respectively, 10/14, 27/31 and 31/35 draft eligibility errors were withheld or corrected. These counts come from a counterfactual in which drafts are marked eligible. The simulation includes no human approval events.

## Error analysis

| Failure mode | Held-out observation |
| --- | --- |
| Narrow vocabulary and action grammar | The rules missed “Print the family pass” (`m5-03`) and “Collect the transfer cart from Bay 3” (`m5-11`). The positive rules require a bounded object vocabulary, even when the verb is familiar. In contrast, the loaner tray pickup with an explicit store location (`m5-10`) survived. The hybrid found 22/35 eligible anchors versus 6/35 for rules, but its new candidates faced the same recognition gate. |
| Layout and multi-line interpretation | The verifier rejected Qwen's flattened quotation for a call split across two original PDF lines (`m5-30`). It also missed the prerequisite on the line above the indented affidavit submission (`m5-19`). All packets parsed successfully, so these were linkage and interpretation failures after parsing. |
| Correct citations with missing material evidence | All four incorrectly eligible verified outputs omitted a separately labeled appointment time. In `m5-01` the exact date and location were cited, while `Time: 09:20` was absent from both the task and its evidence. The affected packets were `m5-01`, `m5-08` and `m5-16`. Citation correctness counts only emitted citations and therefore remained 28/28. |
| Successful conflict blocking | Both Birch Room records (`m5-21`) were withheld because they gave conflicting locations for the same visit ID and date. The Fern Desk records (`m5-22`) were withheld for conflicting dates. Qwen alone projected both sides of those conflicts as ready. |
| Unnecessary hold and missed authority | In `m5-26`, April 6 was explicitly withdrawn, and a complete April 7 instruction replaced it. The verifier instead treated the dates as a live contradiction and withheld both. `m5-08` kept the withdrawn LAKE-18 visit out of eligibility through clarification, but failed to classify the explicit cancellation. |
| Extra candidates versus eligibility errors | In `m5-04`, Qwen proposed calling the intake desk from its contact line as a separate task. The verifier rejected the unrelated-action proposal. In `m5-12`, Qwen alone marked the folding cart pickup ready despite the explicitly unavailable pickup point. The verified systems emitted no ready task there. |

For the rules, 29 of the 35 eligible tasks were omitted, one was explicitly held, and four matching tasks were issued incompletely. Only one met the full eligibility definition. The classifier, Qwen and hybrid proposed more eligible tasks, but the shared verifier retained the same one. The 538 diagnostic ledger rows include overlapping labels for an underlying error, such as a missing field and the resulting incorrect eligibility decision. [Per-example error ledger](../benchmark/results/m5-held-out/errors.jsonl)

## Execution and reproducibility

The algorithm and protocol were pinned in `c484407`. Final sources, labels and their digests were sealed at `8dc0a32`. There were two capture launches. The first brought up the local Vulkan server but could not reach it from the workspace sandbox. It sent zero packet requests and produced no predictions. The second used authorized loopback access and produced 30 responses from 30 requests, with no malformed responses or runtime failures. There was **one primary scoring attempt**, followed by offline integrity and deterministic rescoring checks. Source and gold files stayed sealed through the run. No corrected or exploratory scores replaced the original. [Startup receipt](../benchmark/results/m5-held-out/startup-attempt-1.json) · [Scored capture](../benchmark/results/m5-held-out/capture-attempt.json) · [Scoring receipt](../benchmark/results/m5-held-out/scoring-attempt.json)

On the local Windows workstation, Qwen median inference was 5.65 seconds per packet, with 4.14 seconds to start, about 2,743 MiB of Vulkan device buffers and 3,882 MiB peak host working set. The AMD Ryzen 9 8945HS host used an NVIDIA RTX 4070 Laptop GPU. The rules, classifier and hybrid took 0.42 ms, 0.34 ms and 0.64 ms respectively at the median for extraction plus verification on already parsed packets. These timings are workstation measurements from this run. [Runtime measurements](../benchmark/results/m5-held-out/runtime.json)

The local workspace defaults to the frozen rule extractor and displays its engine per packet. The upload test compared parsed documents, candidates, tasks, findings and verifier decisions to the archived primary outputs on all 24 development and 30 held-out fixtures. The 45 automated tests and four real Chrome tests passed, covering evidence, clarification, approval, assignment, completion, persistence, and recoverable analysis failures. Restoring the benchmark scores requires the pinned Node and npm dependencies and the committed predictions. Local model inference is optional for replay and may vary on a fresh run. [Archive and commands](../benchmark/results/m5-held-out/README.md)

## Limitations and next research steps

This is a small, English-language synthetic cohort. The same development agent authored and audited the labels, with prior knowledge of the extractor family. Reference decisions, especially source scope and the required logistics fields, have limited reviewer validation. The explicit vocabulary rules and one-line citation contract constrain both domain coverage and the value of model proposals. The protocol measures extraction, evidence and eligibility on texts. It does not measure caregiver comprehension, actual handoffs, clinical accuracy or patient outcomes. The zero observed development errors and the reductions from verification on held-out inputs do not establish clinical safety.

For M6, use a demo packet outside both benchmark splits. Show one correctly grounded task, a conflict held for clarification and the human approval boundary. Present both development and held-out results and include the full offline archive. For a future research version, prioritize linking material fields across lines, respecting scoped replacements and cancellations, and separating semantic verification from proposal grammar. Evaluate any revised system only on a fresh cohort with independent annotation and adjudication.
