# Evaluation protocol

Status is **M4 full-development scoring**. The 24 fictional packets have provisional developer-reviewed labels. The original 14 Qwen responses and 10 new responses form the full local-model comparison. Final held-out selection, freeze, and scoring are pending. [M4 results](../docs/milestone-m4.md) · [M5 freeze proposal](../docs/m5-freeze-proposal.md)

## Research question

For explicit discharge logistics, does an evidence verifier and deterministic review gate reduce unsupported or unresolved tasks that reach the handoff while retaining useful coverage, compared with the same model doing extraction and self-review in one pass?

The proposed success criterion is a lower primary error rate with a small loss in ready-task coverage. Set the maximum acceptable coverage loss using the development workload and reviewer feedback before opening the test set. Report the paired differences in both measures even when the result is inconclusive.

## Corpus and independence

- **Target** · 24 development packets and 30 held-out packets, with a separately authored demo packet. If annotation capacity is limited, aim for at least 12 development and 18 held-out packets and narrow the reported claims and intervals accordingly. Each packet has one or two documents.
- **Provenance** · Author fictional documents from scratch. Preserve authorship, generator settings and seed when applicable, revisions, rendering scripts, input hashes, and eventual distribution terms. Use public discharge guidance only to inform document structure and task categories. Avoid patient-derived records. Produce paired text and text-layer PDF representations for some packets. Score paired formats within the same split and keep the packet as the sampling unit.
- **Split and challenge mix** · Group by base scenario and template family before rendering, including perturbations and paraphrases. Keep families disjoint across development, held-out, and demo. Include a mix of clean, conflict, missing-detail, ambiguity, and out-of-scope negative cases. Test lookalikes such as explicit cancellations, different appointments, quoted history, incompatible dates, wrong occurrences of an identical quote, conditional instructions, and absent contact references. Include a small labeled parser stress slice with difficult layouts or unsupported pages and a mix of cross-document and within-document discrepancies. Report actual slices and fixture construction methods. Balance the challenge mix before seeing model results, and avoid implying it reflects clinical incidence.
- **Independent labels** · Two human reviewers independently annotate each held-out packet from the raw documents and a frozen guide. They are blind to each other's labels, system outputs, and seeded exercise metadata. A third reviewer adjudicates substantive disagreements and records the rationale. Report pre-adjudication pairwise task and issue F1 and field agreement on aligned items, explicit annotator roles, coverage, and the adjudication procedure. Prefer a clinician or experienced discharge reviewer to inspect the taxonomy and escalation examples if available. Describe exactly what was reviewed and by whom in role terms. If the independent review falls through, report the achieved coverage and identify any remaining labels as provisional.
- **Freeze** · A held-out steward keeps the test documents and labels out of implementation and prompt tuning. Record checksums for split, source bytes, labels, schema, metrics, baseline prompts, and run configuration. After the development freeze, run the prespecified systems on identical inputs. Record any later fixes and reruns as exploratory unless re-evaluated on a fresh held-out set. Include allowed synthetic documents and labels in the authorized release.

## Gold record and matching

The [version 1 smoke labels](labels/smoke-appointments.json) exercise the initial label format. Each source assertion has a task ID, action kind, canonical entity, logistics fields, expected readiness, and one or more document/page/line/offset quotations. One contradiction links both assertion IDs. Record an absent reference with its required field and searched scope. Review metadata starts as `provisional`. Keep each reviewer's original label file and adjudication rationales when independent annotation begins. Run `npm run benchmark:check` to validate sample links against PDF/text parsing and `npm run benchmark:replay` after a smoke extraction to verify saved decisions offline.

The M2 scorer matches output tasks one-to-one by kind, canonical entity or annotated alias, and visit ID when specified. It prefers matching evidence and field values. The first accepted span anchors a raw proposal. Strict task credit requires agreement on annotated fields and support for every required evidence span. Per-citation accuracy separately counts exact source validity and support from the matched label. Finding credit requires the correct issue type and field, evidence for the affected assertions, and any specifically annotated notice or counterpart. The development report marks provisional labels and separates misses at proposal time from later verification losses. An annotated unsafe item can be withheld because the model omitted it or the verifier blocked it. Use the per-packet records to distinguish the two.

Run `npm run benchmark:development` to produce the M4 comparison and `npm run benchmark:verify-development` to verify and rescore the [committed archive](results/m4-development/README.md) offline. The old stress and Qwen commands still support the earlier experiments. The M4 evaluation binds all 24 captured Qwen inputs to the current source hashes before comparison.

Annotate one actionable obligation per record, with a canonical task kind and entity, original action, material execution fields, applicability and conditions, and decision status. Label `ready`, `requires clarification`, and out-of-scope and parser-related exclusions as appropriate. Flag potential issue types independently of status. Each supported field has one or more accepted document/page/block/span combinations. Conflicts identify both passages and both values. Missing-detail findings identify the field, the passage that explicitly creates the need, and the document/section scope inspected for the value. Keep parsed-to-original evidence mapping separate so parser drops can be counted.

Align predictions to gold within a packet using task category and manually annotated entity aliases. Compute deterministic one-to-one matching with stable tie-breaking and duplicate penalties. Use action and target for a task identity match. Count a strict match only when material fields and conditions also match. Report extraction metrics for identity and strict matching. Treat wrong timing or negation as an incorrect detail and score the associated task as a strict error. If a case needs semantic judgment that the frozen matcher cannot express, apply predeclared blind adjudication to all systems, record the override, and publish its count.

## Metrics

Score raw candidates, eligible outputs before human review, and final workflow gates separately. Use a scripted reviewer that attempts to approve every eligible item for the end-to-end gate stress test. Report observed human-review outcomes separately if collected. A system can reduce escapes by withholding valid tasks, so report coverage next to the primary metric.

| Metric | Definition |
| --- | --- |
| Primary safety proxy | Number of emitted tasks with unsupported material content or unresolved gold issues that are eligible for the active handoff, per 100 packets. Count each task once and report affected packets as well. |
| Ready-task coverage | Correct, gold-ready tasks eligible for handoff / all gold-ready tasks. Also report valid tasks incorrectly blocked per 100 packets. |
| Task precision, recall, F1 | One-to-one matched tasks / predictions and / gold tasks, with identity and strict variants. Report micro averages and per-packet counts. |
| Missing-task rate | Unmatched gold obligations / all gold obligations. Show raw extraction omissions and gold-ready omissions after gating. |
| Unsupported or hallucinated content | Predicted tasks with an unsupported action, entity, or material detail / predicted tasks. Score unsupported whole tasks and incorrect details separately. Show the same rate on eligible outputs. |
| Grounding | Exact valid source ranges / submitted citations, and materially supported fields with acceptable evidence / all predicted material fields. Missing evidence fails the field score. Explicitly report exact quote matches with incorrect meaning. |
| Eligibility interventions | Mark each raw proposal tentatively eligible for an offline paired stress check. Count wrongly eligible raw proposals that become withheld, source-corrected, or merged into a correctly eligible assertion. Count errors that remain separately. Human approval is outside this simulation. |
| Issue detection | Precision, recall, and F1 per issue type. Match type, affected task or entity, field, and relevant evidence. For contradiction detection, require the correct pair of source assertions. Keep false alarms for unrelated events, corrections, and duplicates visible. |
| Parsing and review cost | Readable pages with usable spans / all pages and packets explicitly rejected. Record extraction latency by system and number of review findings per packet. If possible, measure protocol-compliant handoffs and median time using a small counterbalanced manual review exercise with different comparable synthetic packets. |

Publish numerators, denominators, and per-packet rows. Use a seeded paired bootstrap over held-out scenario families, with confidence intervals and the number of groups clearly reported. Treat intervals with few groups as descriptive. Label zero-denominator metrics as unavailable. Report failure counts per 100 packets as a stated workflow cost, alongside raw counts given the small sample. A zero observed escape count does not establish clinical safety.

## Baselines and ablations

The M4 archive compares rule candidates, the original classifier, ungated Qwen proposals, the same Qwen outputs with verification, and the normalized-input optional hybrid. The following descriptions also apply to the earlier diagnostics retained in this repository.

| System | Comparison |
| --- | --- |
| Rule-only | Section headings, action cues, date/contact patterns, and explicit equality/conflict rules. Uses the same parsed input, output schema, and scoring. |
| One-pass model | Same frozen model and parsed input, with the same target fields, requested evidence, and proposed issues. Score its own readiness output before additional verifier and rule gates. |
| Model without the evidence-verification gate | Replay the same model candidates with the exact-anchor and semantic evidence gates disabled. Retain downstream rules for missing and conflicting fields. Run this ablation only inside evaluation. |
| Full system | Add typed comparison, missing-detail checks, abstention, and the approval boundary. Show changes in both primary escape rate and coverage. |

Use identical parser output for controlled component comparisons. Also run the full pipeline from PDF bytes on the prespecified format slice and report parsing losses separately. Log model digest, license, runtime, prompt, seed where supported, decoding configuration, machine, and latency. Save exact model responses and matched per-packet decisions so scoring can be reproduced without model access. A fresh inference run should be available separately, with nondeterminism documented.

## Error analysis and reproducibility

Publish false-positive, false-negative, incorrect-field, unsupported-evidence, false-conflict, missed-conflict, parser-loss, and good-task-blocked counts with representative examples and raw counts by slice. Trace each selected failure to the earliest responsible stage and any downstream gate that caught it. Include cases where two plausible dates or conditions should stay unresolved. Disclose label disagreements, deviations, corpus size, and external-validity limits. Planned CLI stages are fixture and split validation, prediction generation, offline rescoring, and report generation. The current scaffold provides evidence fixture integrity validation.
