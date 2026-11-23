# When the discharge packet is the evidence

Handoff Margin tests whether software can turn fictional discharge logistics into a reviewable caregiver handoff. It proposes appointments, paperwork and equipment tasks, links each task to the original documents, and withholds unresolved tasks. An eligible task still needs a human approval event before assignment in the simulation. Clinical decisions and deployment fall outside this study.

## What the study found

| Cohort | Comparison | Eligible tasks retained | Incorrect eligibility outputs |
| --- | --- | ---: | ---: |
| M4 development · 24 packets | Frozen rules | 28/28 | 0 |
| M5 original held-out · 30 packets | Same frozen rules | 1/35 | 4 |
| M5.5 new cohort · 16 packets | Frozen rules → v2 | 5/20 → 18/20 | 4 → 5 |
| M5.6 new cohort · 18 packets | v2 → v3, both deterministic | 13/19 → 16/19 | 10 → 1 |

The original M5 result exposed a genuine generalization failure. The discovery grammar rarely proposed unfamiliar instructions, and some incomplete appointments still entered the ready queue. v2 found more eligible tasks on its subsequent cohort but introduced an extra incorrect eligibility and missed its prespecified criterion. Its errors included a cancellation scoped by an appointment name and clearance marked pending in another document. These are separate fictional cohorts with different task mixes. Only compare configurations directly within the same cohort. The original archives preserve the failures. [Original held-out report](../research-m5.md) · [M5.5 investigation](../m55-investigation.md)

## What v3 verifies

The pipeline parses text-layer PDFs and UTF-8 TXT to original pages and lines with source digests and offsets. It evaluates action proposals against a whole-packet context index. Material fields need attributable evidence, such as an explicit visit identifier or a bounded adjacent label. The verifier checks cancellation scope, competing destinations and other material contradictions, and prerequisites that may span documents. Scoped corrections and explicit prerequisite completions can qualify. Competing authority, vague values and pending clearance produce structured reasons for human review. The reviewer sees the cited passages and can open each original. A clarification note preserves its source and leaves eligibility unchanged. [Implementation and decision cases](../m56-research.md#v3-architecture)

## The frozen paired result

The M5.6 comparison used 18 previously untested synthetic packets, 31 PDF or TXT documents, 32 labeled tasks and 19 eligible tasks. The implementation and protocol were sealed before case authoring, then references and labels were sealed before inference. Preparation included split and lexical-overlap checks and a source-only label audit with Codex assistance. The labels are provisional and received no independent human or clinical annotation. The verification protocol records exact grounding and semantic support separately and scores missing tasks apart from tasks explicitly held. [M5.6 protocol](../m56-preregistration.md) · [Source and label provenance](../../benchmark/research-v3/cohort/provenance.md)

On the same packets, v3 retained three more eligible tasks and incurred nine fewer incorrect eligibility outputs than v2. It met both prespecified criteria. The same-cohort baselines included frozen rules and a local classifier with verification, Qwen alone and with verification, and rules-only and Qwen-assisted variants for v2 and v3. Unverified Qwen produced 24 incorrect eligibility outputs. Qwen helped v3 find more candidate proposals but yielded the same final eligibility results. One Qwen timeout remains in the denominator. The application uses deterministic v3. [Full results and ablations](../m56-research.md#new-cohort-results)

![Frozen M5.6 paired comparison for v2 and v3](../figures/m56-frozen-comparison.svg)

v3 matched 30 of 32 gold tasks with task precision of 30/31. All 52 cited spans matched their original text, and 47/52 supported their matched assertions semantically. Four of six contradiction findings matched the four gold contradictions. Incorrect eligibility is a count of outputs, and several can occur in one packet. The study does not estimate a clinical risk reduction. [Scoring archive](../../benchmark/results/m56-new-cohort)

## Errors that remain

- One exact staff-only directive was surfaced as a household-ready task (`v3n-15`). Actor attribution failed despite the exact citation. The demo uses the same evaluated engine with this limitation.
- One valid marked-copy carry was withheld when v3 inherited the scope of a separate delivery conflict (`v3n-13`).
- Two eligible tasks were omitted. The first was an outer travel label (`v3n-09`) and the second was an indirectly worded instruction to put an authorization in a bag (`v3n-14`).
- Two contradiction flags were extra, and v3 missed one of the two annotated prerequisite findings. Synthetic case sizes and wording families limit what these counts establish about authentic discharge paperwork. [Context decisions](../../benchmark/results/m56-new-cohort/context-decisions.json) · [Error ledger](../../benchmark/results/m56-new-cohort/errors.jsonl)

## Reproduce the evidence

Use Node.js 24 and install the locked dependencies with `npm ci --ignore-scripts`. With dependencies present, these commands verify the archived checksums and reproduce scores and error ledgers offline without model inference. The archived Qwen responses and timeout stay in the comparison. See the archive instructions for separately reproducing inference. [M5 archive](../../benchmark/results/m5-held-out/README.md) · [M5.6 archive](../../benchmark/results/m56-new-cohort/README.md)

```sh
npm run benchmark:check
npm run benchmark:verify-development
npm run benchmark:verify-held-out
npm run benchmark:research-v2 -- verify benchmark/results/m55-development
npm run benchmark:research-v2 -- verify benchmark/results/m55-new-cohort
npm run benchmark:research-v3 -- verify benchmark/results/m56-exposed
npm run benchmark:research-v3 -- verify benchmark/results/m56-new-cohort
```

The application parity test uploads the 34 shared M5.6 packets and compares parsed originals, proposals, tasks, findings, evidence and structured context decisions against the frozen audit files. The Harbor Home demonstration is a separate fictional packet. [Parity test](../../tests/application-parity.test.ts) · [Demo documents](../../benchmark/demo-v3)
