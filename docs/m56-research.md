# CareRelay · Packet-wide verification

CareRelay is a synthetic discharge-logistics research prototype for source-linked human review. It tests whether a verifier can preserve useful paperwork, appointment and equipment tasks while keeping unresolved or unsupported instructions out of the ready queue. Assignment requires human approval and is a simulated coordination workflow.

## The generalization failure

**Frozen rules retained 28/28 eligible tasks on M4 development and 1/35 on the original 30-packet M5 held-out cohort.** Four incomplete appointment outputs were incorrectly eligible on M5. The original study remains the project’s central evidence about distribution shift. Its sources, labels, outputs, code and report remain reproducible at their original paths. The v2 investigation showed that requiring the same narrow grammar for discovery and verification rejected plausible model proposals, and that exact citations alone failed to detect omitted appointment times. [Original M5 study](research-m5.md) · [M5.5 diagnosis](m55-investigation.md)

The v2 engine added broader source-backed actions, typed field evidence, and checks for material completeness and scoped prerequisites. On its separate 16-packet synthetic cohort with developer-reviewed labels, it retained 18/20 eligible tasks versus 5/20 frozen rules. Its incorrect eligibility count rose from four to five and it missed its prespecified decision criterion. The five v2 events exposed an unassigned pickup location, a cancellation without a visit code, two destinations for the same submission, and a pending clearance in a separate document. [Original M5.5 new-cohort archive](../benchmark/results/m55-new-cohort/README.md)

## v3 architecture

```mermaid
flowchart LR
    A[Original PDF or TXT document pair] --> B[Pages, lines, source digests and offsets]
    B --> C[Verified v2 action proposals]
    B --> D[Packet-wide context index]
    D --> E[Scoped dates, times, contacts and destinations]
    D --> F[Cancellation, correction and clearance records]
    C --> G[Context-aware eligibility decision]
    E --> G
    F --> G
    G --> H[Exact evidence and reason for clarification]
    G --> I[Ready for human review]
    I --> J[Approval before assignment and completion]
```

v3 verifies the proposal and the rest of the packet. It links fields to their original spans through explicit IDs, exact owners, or bounded adjacent labels. Placeholder and unclear values get a missing-field or ambiguity reason. A unique explicitly named appointment can match a definite cancellation. Competing occurrences with no unique match get a cancellation-target hold. Submissions with the same identity and conflicting destinations stay held. A positively scoped correction with a supported replacement may supersede an earlier assertion. v3 preserves exact evidence for both the current and earlier source and treats rival notices as an authority question.

Requirements can be linked across documents by reference ID. A clear completion statement can resolve a single scoped prerequisite. Pending and speculative language, competing conditions, and mismatched references remain unresolved. Structured context reasons distinguish missing fields, contradictory dates or times, conflicting destinations or contacts, an unresolved cancellation target, pending clearance, ambiguous authority, unsupported actions, and insufficient source support. These reasons map to the existing review workflow without granting authorization. [Implementation freeze](../benchmark/research-v3/implementation-freeze.json)

## Post-hoc v3 development

The M5.5 cohort was exposed while developing v3. Replaying the unchanged M5.5 sources, labels, and prior model responses gives the following comparison. These results describe development on previously inspected material.

| Configuration | Retained from 20 eligible tasks | Wrong-ready across 16 packets |
| --- | ---: | ---: |
| Frozen rules, classifier, and verified Qwen | 5 each | 4 each |
| Frozen Qwen alone | 9 | 26 |
| v2 rules and hybrid | 18 each | 5 each |
| v3 rules and hybrid | 18 each | 0 each |

Neither v3 configuration explicitly withheld a gold-ready task on the exposed cohort. The five former wrong-ready outputs became two destination holds, a missing-location hold, a pending-clearance hold, and an explicit cancellation. Both v3 configurations still omitted the two actions in the unsupported compound print-and-submit bullet. The rule-based primary avoids a model dependency in the application. Qwen stays available for the research comparison. [Exposed-cohort archive](../benchmark/results/m56-exposed/README.md)

## New frozen study design

The protocol and implementation were committed at `bea66d5` before the sources were authored. A source-only stage audited the gold labels and exact references, then sealed them at `b85591a` before inference. The fresh cohort contains 18 packets, 31 text-layer PDF or UTF-8 TXT documents, 32 task assertions, 19 eligible assertions, 12 findings, and five exclusions. It uses 18 scenario families and 31 source-template families. The split checks against M4, M5 and M5.5 found no exact or normalized duplicates. Maximum nearest lexical overlaps were 0.061 for packets and 0.135 for documents. Two source-stage revisions addressed potential scenario overlap before labels or predictions. Codex authored the synthetic cases and audited the labels in separate source-only stages under the owner's direction. There was no independent human annotation or clinical review. [Protocol](m56-preregistration.md) · [Source and label provenance](../benchmark/research-v3/cohort/provenance.md)

The primary criterion required at least one fewer wrong-ready event than v2 rules on these same packets and at most one fewer eligible task retained. Each incorrectly ready output counts once. An omitted task and an explicitly held task have separate outcomes. Exact grounding checks quote characters and source ranges. Semantic grounding checks whether the cited passage supports the gold assertion. The evidence test also records whether material fields were present, missing or changed on matched ready outputs. The preserved comparison includes all eight systems and one Qwen request per packet, using the frozen prompt.

## New-cohort results

**Deterministic v3 met both prespecified criteria.** It retained 16/19 eligible tasks versus 13/19 for v2 rules, and produced one incorrectly eligible output versus 10. Wrong eligibility fell from 55.6 to 5.6 events per 100 packets. The affected packet count fell from 9/18 to 1/18. This is a paired synthetic result from one frozen cohort.

| Configuration | Retained | Incorrectly eligible, raw / per 100 packets | Packets affected | Explicitly blocked eligible tasks | Eligible omissions |
| --- | ---: | ---: | ---: | ---: | ---: |
| Frozen rules | 5/19 | 7 / 38.9 | 6/18 | 0/19 | 13 |
| Frozen classifier + verifier | 5/19 | 7 / 38.9 | 6/18 | 0/19 | 13 |
| Frozen Qwen alone | 9/19 | 24 / 133.3 | 12/18 | 0/19 | 7 |
| Frozen Qwen + verifier | 4/19 | 5 / 27.8 | 5/18 | 0/19 | 14 |
| v2 rules | 13/19 | 10 / 55.6 | 9/18 | 2/19 | 3 |
| v2 hybrid | 13/19 | 10 / 55.6 | 9/18 | 2/19 | 3 |
| v3 rules | 16/19 | 1 / 5.6 | 1/18 | 1/19 | 2 |
| v3 hybrid | 16/19 | 1 / 5.6 | 1/18 | 1/19 | 2 |

![Paired v2 and v3 comparison on the new synthetic cohort, showing more retained eligible tasks and fewer wrong-ready outputs](figures/m56-frozen-comparison.svg)

| Configuration | Proposal recall | Task precision | Task recall | Exact citations | Semantically supported citations | Contradiction recall |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Frozen rules | 13/32 | 13/13 | 13/32 | 19/19 | 18/19 | 0/4 |
| Frozen classifier + verifier | 21/32 | 13/13 | 13/32 | 19/19 | 18/19 | 0/4 |
| Frozen Qwen alone | 22/32 | 18/33 | 18/32 | 31/33 | 17/33 | 0/4 |
| Frozen Qwen + verifier | 22/32 | 10/10 | 10/32 | 14/14 | 13/14 | 0/4 |
| v2 rules | 29/32 | 29/30 | 29/32 | 45/45 | 40/45 | 1/4 |
| v2 hybrid | 31/32 | 29/30 | 29/32 | 45/45 | 40/45 | 1/4 |
| v3 rules | 30/32 | 30/31 | 30/32 | 52/52 | 47/52 | 4/4 |
| v3 hybrid | 32/32 | 30/31 | 30/32 | 52/52 | 47/52 | 4/4 |

Deterministic v3 produced six contradiction findings and four matched gold, for 4/6 precision. It detected the explicit cancellation and one of two annotated prerequisite findings. Among matched ready outputs with reference fields it omitted or altered zero of two dates, zero of two times, zero of one phone, and zero of eight destinations. Those denominators are emitted ready outputs with that gold field. Whole-task omissions and blocks are separately counted in the first table. v2 omitted one of four annotated times on its matched ready outputs. [Metrics](../benchmark/results/m56-new-cohort/metrics.json)

Qwen improved proposal recall from 30/32 in v3 rules to 32/32 in the hybrid, and the final outcomes were identical. Of the 18 requests, 17 had valid responses and one timed out at the fixed 90-second limit. The timed-out case has no Qwen proposals and remains in every denominator. The hybrid retains its deterministic proposals. Qwen inference had a 14.20 s median across all 18 requests, including the timeout. The Windows Vulkan server peaked at 3,741 MiB of host working set and reported about 2,743 MiB of device buffers. Deterministic v3 took 1.48 ms at the median on parsed sources, versus 0.69 ms for v2. These are one-workstation observations. [Timing](../benchmark/results/m56-new-cohort/runtime.json) · [Raw Qwen requests and failures](../benchmark/results/m56-new-cohort/qwen-traces.jsonl)

## Remaining errors

- **Wrong-ready actor assignment.** In `v3n-15`, v3 surfaced the operator identification sheet as a household task even though the document placed it under a facility-staff heading. The exact citation supported the printed directive but missed its intended actor.
- **Overbroad scope.** In `v3n-13`, v3 correctly held the delivery with conflicting destinations, then unnecessarily held the independent marked-copy carry after inheriting the same reference scope.
- **Two extraction omissions.** v3 missed the outer travel label in `v3n-09` and an oblique request to put a signed authorization in a bag in `v3n-14`. The context gate cannot recover an action that never reaches it.
- **Imperfect interpretation of conflicts.** Two extra contradiction findings remained. Annotated prerequisites and exact-citation semantic support also had residual misses. The archived context decisions and 467-row error ledger show the scope links and underlying source spans.

The cohort is small and fictional, the references are provisional, and the same development agent designed and audited them. The verifier still depends on expressible scope and a supported logistics grammar. The study estimates neither real-world clinical performance nor the effect of an actual handoff. [Context decisions](../benchmark/results/m56-new-cohort/context-decisions.json) · [Error ledger](../benchmark/results/m56-new-cohort/errors.jsonl)

## Reproduction and application decision

Run `npm run benchmark:research-v3 -- verify benchmark/results/m56-new-cohort` with the pinned Node and npm dependencies. It verifies the archived SHA-256 digests and reproduces the eight metrics sets and ledger without inference. The M4, M5, both M5.5 and exposed v3 archives also replay offline. The new-cohort inference and score ran once. The model timeout and the original errors are included in that archive. [Archive instructions](../benchmark/results/m56-new-cohort/README.md) · [Attempt](../benchmark/results/m56-new-cohort/attempt.json)

The default engine stays at the approved configuration pending owner review. The measured gain supports recommending deterministic v3 for the synthetic demo and as a candidate for the synthetic workspace default. v3 is selectable in the local preview. **65 automated tests and seven Chrome tests passed**, including uploads, source highlighting, clarification, rejection of unauthorized assignment, approval, assignment, completion, and history after reload. [Desktop](figures/m56-desktop.png) · [Mobile](figures/m56-mobile.png) · [M6 storyboard and schedule](m6-submission-kit.md)
