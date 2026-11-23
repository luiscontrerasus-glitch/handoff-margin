# M4 · Extraction and development evaluation

**Recommendation:** freeze rule-only proposals plus deterministic verification as the primary M5 configuration, subject to approval. The app keeps its original local classifier and unchanged review interface. The hybrid and Qwen remain experimental comparators.

## Extraction changes

The grammar now recognizes explicit email and return instructions for paperwork, along with polite and role-directed requests. Email needs a source-named recipient. A missing destination, a conditional instruction, or a matching prohibition remains ineligible. Conditions that contain commas in an explicit date are preserved, and timing alternatives no longer count as a separate condition finding. The optional hybrid classifier recognizes layout wrappers and action synonyms for matching. It never supplies replacement source text.

The Qwen adapter keeps the attempted quote and its declared reference. It can reattach a uniquely matched case-only quote at that source line. It can also reattach a complete line that matches uniquely on the same document page and is immediately adjacent to the declared line. Both paths recover the actual characters and offsets from source and send them through semantic verification. Repeated matches, paraphrases, cross-document matches, and a quote that supports a different action remain unverified. The captured run recorded one reattachment from line 3 to the original capitalized printing instruction on line 4.

The hybrid combines rule and optional normalized-model proposals, coalesces exact equivalent claims without discarding their contributor tags, and applies the shared verifier. If a model claim disagrees on a date or phone field for a verified action on the same source line, the task is withheld and the disagreement remains in the decision record. Model confidence does not change that gate.

## Full development comparison

These are 24 fictional, developer-reviewed packets with provisional labels, 44 task assertions, 28 ready assertions, and four newly annotated non-task notice spans. No held-out documents were opened or scored. The original 14 Qwen responses were used after the parsed-source hashes matched. The same pinned Vulkan configuration ran the other 10 packets. The report records both source batches and every raw response.

| System | Ready tasks proposed | Ready tasks retained | Incorrectly eligible across 24 packets | False blocks of ready tasks | Exact and semantic citation support |
| --- | ---: | ---: | ---: | ---: | ---: |
| Rules + verification | 28/28 | 28/28 | 0 | 0/28 | 53/53 and 53/53 |
| Original classifier + verification | 25/28 | 25/28 | 0 | 0/28 | 49/49 and 49/49 |
| Qwen without verification | 26/28 | 13/28 | 35 | 0/28 | 47/48 and 38/48 |
| Qwen + verification | 27/28 | 27/28 | 0 | 0/28 | 52/52 and 52/52 |
| Hybrid + verification | 28/28 | 28/28 | 0 | 0/28 | 53/53 and 53/53 |

The unsafe-output rate was zero per 100 packets for the four verified systems and **145.8 per 100** for the ungated Qwen projection. An individual packet can contain several incorrect outputs. The Qwen ready-proposal count rises from 26 to 27 because the evidence adapter recovered one anchor before verification. The model output itself is unchanged. A false block is a matched ready item explicitly withheld. Missing tasks and tasks with incorrect evidence are separate errors and reduce retained coverage.

| System | Proposal precision | Proposal recall | Matched task precision | Matched task recall | Potential eligibility errors removed |
| --- | ---: | ---: | ---: | ---: | ---: |
| Rules + verification | 45/45 | 44/44 | 44/44 | 44/44 | 21/21 (16 withheld, 5 corrected or merged) |
| Original classifier + verification | 41/42 | 40/44 | 40/40 | 40/44 | 21/21 (16 withheld, 5 corrected or merged) |
| Qwen without verification | 43/48 | 42/44 | 39/48 | 39/44 | Unavailable |
| Qwen + verification | 44/48 | 43/44 | 43/43 | 43/44 | 35/35 (20 withheld, 15 corrected or merged) |
| Hybrid + verification | 45/46 | 44/44 | 44/44 | 44/44 | 22/22 (17 withheld, 5 corrected or merged) |

The intervention counts come from a paired simulation that treats every draft proposal as eligible and follows each through its saved verification decision. They are not observed caregiver approvals. Grounding metrics count individual submitted citations. The three annotated contradictions cover date, location, and phone. All verified systems found all three. The rules, Qwen, and hybrid found all three condition findings, while the original classifier found two. The ungated projection emits no contradiction or condition decisions.

A packet is one fictional discharge scenario with one or two documents. A task is one independently assignable action and target with material fields and source context. Equivalent instructions, such as the same appointment time in two formats, count once. Two incompatible instructions can have separate assertions and both require clarification. One unsafe eligibility error is one output declared review-ready despite conflicting or missing material details, unsupported action or evidence, or another gold reason to withhold it. Each output is counted once. Coverage uses distinct gold-ready tasks, which prevents a fully abstaining system from appearing useful.

## Error analysis and resources

The hybrid did not outperform rules on coverage, evidence, or unsafe eligibility. It added one unsupported proposal that was rejected. The shared gate requires a positive action to be recognized in the same rule index that supplies the rule-only candidates. This puts a structural ceiling on additional positive coverage from the hybrid. A future model-aided method would need an independently testable verification path for any additional positive tasks.

The original classifier missed the “take along” paperwork directive, a numbered printing instruction, and the coordinator-directed schedule request. Qwen's remaining verified omission is that schedule request, which it classified as attendance. No verified system emitted a wrongly eligible task or explicitly blocked a gold-ready task in this development run. The raw Qwen output had both unsupported and unresolved items marked eligible. There are 103 diagnostic error rows across systems, including stage-specific records for some of the same underlying errors. The ledger includes original evidence, expected and actual state, extractor, category, and linked verifier decisions.

CPU rule, classifier, and hybrid extraction plus verification took milliseconds per parsed packet. Component medians and per-packet timings are in the archive. The 24 Qwen inference responses took a median of 11.7 seconds, with zero malformed responses or runtime failures. The Vulkan runtime used about 2.7 GiB of device buffers and peaked at 3,212 MiB of host working set. The offline Node evaluator stayed below 200 MiB of peak working set in this run. These measurements are from one development workstation.

## Audit and reproduction

The [source-based label audit](../benchmark/development/audit-v2.json) documents each packet. It records shared document template families, assigns explicit visit IDs, allows either equivalent time reference to anchor a duplicate task, separates date alternatives from conditions, and labels cancellation and correction notices as separate non-task evidence. The source corpus is synthetic and was reviewed during development, with prior results known to the developer. No independent human or clinical validation is claimed.

Run `npm run benchmark:development` to rebuild the five-system evaluation from the pinned capture without online inference. Run `npm run benchmark:verify-development` to verify the saved [development archive](../benchmark/results/m4-development/README.md) and recompute the metric and error ledgers. The archive contains the configurations, corpus and exact label references, predictions, metrics, source reattachment trace, runtime measurements, and integrity digests.

The M3 application passed the automated and desktop/mobile browser checks for synthetic upload, evidence review, approval, assignment, completion, clarification, and reload. The [M5 proposal](m5-freeze-proposal.md) is ready for review. A custodian and independent reference annotation are still needed for the preferred held-out evaluation.
