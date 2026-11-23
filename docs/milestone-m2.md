# M2 · Deterministic verification and clarification

## Review decisions

Each model proposal has a decision with a source validity result, separately recorded classifier score, exact supporting and related passages, reasons, missing fields, conditions, any correction evidence, and a short reviewer check. A complete action-and-target span can be verified against its surrounding source. The verifier restores conditions outside the model's quoted span. A real quote for a different action or an unsupported date or contact is rejected.

The verifier scans the entire parsed packet for supported instructions and notices, even when the model only proposes one side. Absolute dates and clock times, places, named phone contacts, and pickup or delivery purposes are compared within the task identity rules. A visit identifier can link a bounded labeled date or location in a second document. A phone line needs an exact owner match, and an adjacent split date or wrapped instruction retains its contributing citations. Duplicate phrasing can share a task when its action, target, identifier, and logistical details agree.

| Evidence | Decision |
| --- | --- |
| Explicit cancellation for a visit identifier | Cancel the visit and explicitly linked duties. Keep the notice and original instruction visible. |
| Direct prohibition of a named logistics task | Cancel a clearly matched task. An unresolved condition or uncertain appointment identity leaves it blocked. |
| Explicit replacement of one date by another for the same visit | Retire the old attendance assertion. A replacement is eligible only when a separate instruction supports it and its other checks pass. |
| Later print date alone, competing corrections, or cancellation alongside correction | Require clarification. Document recency carries no authority by itself. |
| Condition, missing bound value, historical section, or clinical instruction | Preserve the evidence and keep the affected action out of the review-ready list. |

An external clarification can be recorded with attribution, channel, received time, source revision hashes, and an append-only provenance review history. Recording or reviewing a statement leaves the original evidence and decision intact. The core record contract is implemented. A browser form and persistence remain M3 work.

## Development stress results

The diagnostic set contains 14 fictional packets, 27 logistics assertions, and one labeled historical exclusion. All labels are provisional. The classifier weights and 49 training lines are unchanged. The stress set is separate from training and from the M1 smoke set. There is no held-out result or clinical validation.

| System | Proposals detected | Valid tasks retained | Incorrectly eligible outputs | Annotated unsafe items withheld |
| --- | ---: | ---: | ---: | ---: |
| Rule-only proposals with verification | 26/27 | 16/17 | 0 across 14 packets | 11/11 |
| One-pass model proposals | 24/27 | 10/17 | 15 across 14 packets | 1/11 |
| Model with evidence gate bypassed in evaluation | 24/27 | 14/17 | 2 across 14 packets | 10/11 |
| Complete model and verifier | 24/27 | 14/17 | 0 across 14 packets | 11/11 |

The initial run let the colloquial notice “Your appointment for visit C-33 is off” escape. The verifier now handles that explicit visit-linked wording. The initial run also lost a wrapped paperwork action. The change reconnects adjacent lines in a narrow context and preserves both spans. The table reflects the rerun on the same development set. Treat these fixes as regression evidence. The held-out set must use unseen phrasings and templates.

The rule-only comparator retained two more eligible tasks than the current model with the same verifier. The local classifier missed “Take along” and a numbered “Print out” command, and it missed an instruction introduced by “Only if.” The full pipeline still omitted an email instruction after the model proposed it, because the verifier's current action grammar lacks that construction. It correctly rejected the classifier's historical suggestion. The run observed zero valid tasks explicitly moved into a blocked state. Three valid tasks were still omitted by the full pipeline.

Keep the classifier and rule-only comparator pinned. A candidate for the next model experiment is Qwen3-4B-Instruct-2507 with quantized local inference through llama.cpp, constrained to emit source-linked JSON candidates. Compare coverage, review-eligible errors, and latency against both existing systems on new development families before any adoption. This model was researched and has not been installed or run. [Qwen3 release repository](https://github.com/QwenLM/Qwen3) · [llama.cpp server documentation](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)

## Reproduction and remaining limits

- Run `npm run benchmark:stress` to produce the four saved prediction sets and provisional labels in `artifacts/local/`. Run `npm run benchmark:score` to read them offline and emit `development-scores.json`. The report has raw counts, denominators, citation accuracy, contradiction counts by field, and per-packet extraction and verification errors.
- Complete M3 with a review-first source pane, distinct eligibility states, a source-backed clarification form, and server-enforced approval and assignment. Retain the packet limits and source-revision checks as browser inputs are added.
- The verifier uses bounded English patterns and attached text-layer evidence. Novel notice wording, action sentences broken across several lines, names that are synonyms for the same desk, and unlabeled or overlapping layouts can still cause misses. Complex negation and precedence require source review. Formal held-out scoring awaits independent annotation, group freeze, and uncertainty analysis.
