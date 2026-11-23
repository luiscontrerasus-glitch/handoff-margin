# Research and scope decision

Reviewed November 22, 2026. Recommended for owner review.

## Official requirements

The submission deadline is **Friday, December 4, 2026, at 11:45 p.m. EST**. The event is online. Entrants must be at least 14 and currently enrolled at an accredited institution. Teams may have up to four people and submit one entry. Confirm eligibility and team membership before submission. [Official rules](https://ai-for-medicine.devpost.com/rules)

Submit a public repository with a runnable project and README, and an end-to-end video of at least 60 seconds. The written entry covers the problem and audience, method, evaluation and measurement procedure, who benefits and who could be harmed, limitations, and plans for another month. Credit external models, data, and code, and disclose AI tool use and what those tools did. Data use must follow access terms, and identifiable people appearing in video need consent. The organizer allows existing projects. The owner's publication and submission approval is still required. [Official rules](https://ai-for-medicine.devpost.com/rules)

| Criterion | Weight | CareRelay evidence |
| --- | ---: | --- |
| Technical Depth | 25% | Field-level provenance, typed comparison rules, fail-closed review transitions, and ablations |
| Rigor & Reproducibility | 25% | Frozen, independently labeled test set, common baselines, versioned outputs, errors per 100 packets, and scripted rescoring |
| Clinical Relevance & Honesty | 25% | A specific caregiver workflow, explicit safety limits, and documented harms and failure cases |
| Demo Quality | 25% | A packet, two highlighted excerpts, a blocked discrepancy, and a reviewed assignment visible in the first 60 seconds |

Ties favor stronger held-out evaluation. An absent Evaluation section caps Technical Depth and Rigor & Reproducibility at half credit. The organizer panel selects the Grand Prize on the combined rubric, the research award for evaluation quality, and Best User Interface for clarity, navigation, and usability. The awards are certificates. [Event overview and judging criteria](https://ai-for-medicine.devpost.com/) · [Official rules](https://ai-for-medicine.devpost.com/rules)

## Comparable work

| Source | What it establishes for this project |
| --- | --- |
| [Tend Recovery](https://tendrecovery.app/) | Its public description already includes document intake, exact-line evidence, cross-document conflict flags, and approval. Those mechanics alone give CareRelay little distinction. |
| [RelayCare](https://www.getrelaycare.com/features) | This waitlisted product describes discharge document analysis, approval before changes, family handoffs, and assignments. Product claims describe intended capabilities. |
| [Caring Village](https://caringvillage.com/app/) | Family calendars, document storage, AI assistance, and named task ownership are established product features. |
| [AHRQ Re-Engineered Discharge toolkit](https://www.ahrq.gov/patient-safety/settings/hospital/red/toolkit/redtool3.html) | Discharge planning already includes educating patients and caregivers and preparing follow-up. Use the toolkit to orient the workflow and terminology. |
| [Stanceski et al., npj Digital Medicine](https://www.nature.com/articles/s41746-024-01336-w) | In a separate study of generated discharge instructions from 100 summaries, 18% had a potentially harmful AI-attributable issue. The study motivates measuring omissions and unsupported additions in this project's own task. |
| [MIMIC-IV-Note](https://physionet.org/content/mimic-iv-note/2.2/) | Credentialed access and redistribution constraints make it unsuitable for the bundled benchmark. |

An indexed caregiving product uses the CareRelay name. Its landing page returned a server error on direct retrieval, so this finding is a naming risk, with clearance pending. Keep the isolated folder named CareRelay and choose a public title before recording. [Existing CareRelay listing](https://carerelay.app/)

## Assessment

**Proceed with a discharge handoff audit.** The strongest submission asks whether an explicit logistics instruction can be assigned safely within the prototype's rules, shows the passage behind that determination, and leaves a source-linked question when the documents disagree. The research contribution is a transparent, reproducible benchmark and a measured account of what the verification and review gates catch and miss. Existing products already overlap substantially with the workflow. Claims of first-of-kind functionality would be weak.

- A valid citation can still support a different date, action, or condition. Measure exact anchoring and semantic field support independently.
- Missing a real task and overblocking a usable task both matter. Report ready-task coverage and incorrect blocks together with unsafe leakage. The documents alone establish which commitments are explicit, which referenced details are absent, and which provided items disagree. The completeness of the underlying care plan is unobserved.
- Two mentions can refer to different appointments, or one can explicitly cancel or supersede another. Entity alignment and applicability are harder than checking unequal dates. Use a narrow rule set and abstain on unresolved cases.
- Synthetic packets permit open reproduction and deliberate stress tests. They also inflate control over layout and error frequency. Report the test distribution and limit claims to these documents and tasks.
- Human review adds work, especially if the system produces excessive flags. Prefer a short exceptions queue, visible packet limits, and a small review-time comparison if participant capacity permits.

## Proposed scope

- **User** · One family coordinator preparing a logistics handoff after an adult hospital discharge.
- **Input** · One or two English documents from one discharge episode. Run the prototype with controlled synthetic text and text-layer PDFs. Seed the demo with a separate fictional packet.
- **Tasks** · Arrange or attend an explicitly requested follow-up, prepare for an appointment, prepare or deliver paperwork, and coordinate explicitly stated equipment pickup or delivery. A caregiver can assign or complete an approved task in a local workspace.
- **Exceptions** · Identify direct same-task conflicts, unclear dates or references, and required execution details missing from the supplied packet. Keep both sides visible and prepare a neutral question for the treating team. Keep unsupported formats and uncertain candidates out of the assignment view.
- **Release boundary** · Clinical and medication instructions remain in the original source. Translation, OCR, med scheduling, clinical prioritization, triage, external integrations, and cross-device collaboration are outside this submission scope.
