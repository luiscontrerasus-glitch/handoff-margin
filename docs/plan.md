# Milestones through December 4

Dates are Eastern. Proposed work starts after owner review. The schedule assumes one primary builder and time from independent human annotators. Recruit reviewers early so held-out preparation and implementation can proceed independently.

| Window | Milestone | Exit check |
| --- | --- | --- |
| Nov 22 | Research, scope, design, and planning scaffold | Owner reviews the discharge logistics focus, benchmark feasibility, and working name. |
| Nov 23–25 | Lock the task taxonomy, evidence schema, and annotation guide. Pilot several development packets. Test a local model against the rule baseline and arrange independent test custody and annotation. | Follow-up and paperwork extraction runs on development text with links to real excerpts. Confirm model runtime and license, freeze split groups, and schedule reviewers. |
| Nov 26–28 | Implement the checks for source anchoring, conflicting logistics, and missing required execution details. Complete the text-layer PDF path on simple layouts. Build the review and local handoff flow in parallel with held-out authoring and annotation. | A novel development packet reaches a usable local handoff. A conflict and a referenced missing detail remain blocked through the server. |
| Nov 29–Dec 1 | Verify keyboard and mobile review, run safety regressions, freeze prompts, rules, baselines, and metrics. Finish independent labels, adjudication, and freeze hashes. Run held-out evaluation once. | A fresh checkout can run the application and rescore archived traces. Results include baseline coverage and leakage, raw counts, and meaningful failures. |
| Dec 2–3 | Complete error analysis and attribution. Prepare the submission text and record a 90–120 second end-to-end video with a working flow in its first 60 seconds. Rehearse from a fresh checkout. | Local submission bundle is ready, with a private review of the evidence, video, and claims. |
| Dec 4 | Reserve the day for review and packaging fixes. Aim to be ready by 6 p.m. EST. | With owner authorization, verify public repository access, video access, Devpost sections, and submission receipt before 11:45 p.m. EST. |

## Priorities and risks

| Risk | Decision or contingency |
| --- | --- |
| Independent labels arrive late | Lock a smaller group-disjoint held-out set by Nov 29. If independence or coverage is partial, disclose it and keep quantitative claims proportional to the reviewed subset. |
| Local model is too slow or inaccurate | Test by Nov 25. Pare the task taxonomy to follow-up scheduling and appointment paperwork before considering another provider. Keep the rule path runnable and label any replay. |
| PDF reading order breaks provenance | Keep text and a controlled PDF subset working. Reject uncertain layouts, publish parser failure counts, and defer OCR. |
| Similar products and naming | Keep the demonstrable contribution centered on reproducible audit results and clinician clarification. Review the public name by Dec 2. |
| Excessive false conflicts or misses | Pair handoff leakage with ready-task coverage, investigate dev examples, and show actual held-out failures. Keep eligible actions narrow. |
| Scope creep | Prioritize the rules, complete review path, accessible source comparison, and evaluation. Cut export, reminders, and extra views before sacrificing those deliverables. |

The submission prototype demonstrates a complete synthetic workflow and measurable behavior. Future evaluation with consented caregivers or clinicians, authentic documents under suitable authorization, and multi-user permissions belongs in the proposed next month.
