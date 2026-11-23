# Handoff Margin · Draft Devpost entry

**Project name** Handoff Margin

**Tagline** Source-linked review for discharge handoffs.

**Short description** A research workspace that links logistical discharge tasks to the original documents, flags conflicts and missing details, and records human approval before caregiver assignment.

## Inspiration

After discharge, families may need to coordinate a follow-up visit, send paperwork, and collect equipment. The instructions can be spread across a discharge packet and later notes, with a crucial time on another line or two offices named for the same drop-off. I wanted to see whether software could make those logistics easier to review and hand off while making uncertainty visible.

## What it does

The local research workspace reads one or two fictional text-layer PDF or TXT files. It proposes logistical tasks, shows the original passages behind them, and explains which instructions need clarification. The video shows the local upload of both Harbor Home source files. A coordinator can record a clarification, then separately approve, assign and complete eligible work. A clarification record preserves provenance without releasing the hold.

The hosted demonstration opens the same bundled fictional packet. Judges can inspect the follow-up, compare the two drop-off locations and the pending equipment clearance, and carry an eligible task through approval, assignment and completion. The hosted server disables uploads and free-text notes to protect visitor privacy and limit resource use. Each browser session expires after 30 minutes.

## How I built it

PDF.js and a UTF-8 parser produce page and line records with source digests and character ranges. The pipeline proposes structured actions, then verifies them against context across the packet. Explicit references, bounded labels and attributable notices tie dates, times, destinations and prerequisites to the right action. The verifier flags incomplete fields, checks cancellation and correction scope, and holds unresolved contradictions or prerequisites with exact evidence. Node.js, strict TypeScript and SQLite support the workflow, with backend checks requiring human approval before assignment. The hosted demo seeds a separate in-memory SQLite workspace per session. Both modes use deterministic v3. Qwen was tested as an extraction component and comparator.

## Evaluation

**The first frozen rules failed to generalize.** They retained 28/28 eligible tasks in development. The same rules retained just 1/35 on the original 30 unseen packets and incorrectly marked four outputs eligible. On a separate 16-packet synthetic cohort, v2 recovered coverage from 5/20 to 18/20 but increased incorrect eligibility from four to five. The cohorts have different task mixes. The final comparison tests both versions on the same packets.

The final frozen comparison used 18 new synthetic packets, 31 documents, 32 annotated tasks and 19 eligible tasks. The protocol and implementation were sealed before case authoring, and provisional source-linked labels were sealed before inference. Scores distinguish omission, withholding, incorrect eligibility, and exact versus semantically supported citations. The eight configurations include rules, a local classifier, Qwen without and with verification, and deterministic and hybrid variants of v2 and v3.

On the same 18 packets, **whole-packet verification retained 16/19 eligible tasks in v3 versus 13/19 in v2 and reduced incorrect eligibility outputs from 10 to 1**. That is 55.6 versus 5.6 incorrect outputs per 100 synthetic packets. v3 matched 30/32 gold tasks at 30/31 precision. Of 52 citations, 52/52 matched the original text and 47/52 supported the matched claims semantically. The verifier detected all four annotated contradictions, with 4/6 correct flags. Qwen raised v3 proposal recall from 30/32 to 32/32. Final task precision, recall and eligibility results stayed the same. One of 18 Qwen requests timed out and stayed in the evaluation. The archive preserves the documents, labels, checksums, model responses, structured decisions and error ledgers. `npm run benchmark:research-v3 -- verify benchmark/results/m56-new-cohort` reproduces the comparison offline with the locked dependencies installed.

## Who benefits, and who could be harmed

Family caregivers and discharge coordinators are the intended beneficiaries of easier source review and clearer ownership of practical tasks. A caregiver could act on an instruction aimed at staff, miss an omitted task, or confuse eligibility with clinical authorization. One staff-only print instruction was incorrectly surfaced as eligible. The verifier also held one eligible task too broadly and missed two. The prototype uses fictional documents and simulated assignments. Uncertain instructions require care team clarification. The system offers no diagnosis, medication recommendations or treatment changes.

## Limitations

The cohorts are small and synthetic. Codex helped author and source-audit the provisional labels in separate stages, with no independent human annotation or clinical validation. Authentic hospital documents may differ in wording, layout and authority. Exact text matching also cannot establish who should act, as the staff-only failure shows. The results measure behavior on these synthetic packets.

## With another month

I would run a preregistered study with independently annotated, legally usable documents, with adjudication by qualified reviewers and appropriate privacy safeguards. I would test actor attribution and section scope across more layouts and run a usability study on whether reviewers can catch wrong eligibility and identify the source of a hold.

## AI and project attribution

I conceived and directed Handoff Margin, set the technical direction, research questions, development priorities and design decisions. OpenAI Codex substantially assisted implementation, testing, evaluation tooling, documentation and development, including synthetic cases and provisional labels. The selected v3 workspace uses deterministic rules and verification. Local model comparisons used a pinned Qwen configuration and llama.cpp. The repository attribution lists the dependencies, font licenses and model provenance.

## Submission fields pending approval

| Field | Draft value or owner action |
| --- | --- |
| Built with | TypeScript, Node.js, SQLite, PDF.js, Zod, HTML, CSS, Playwright. Qwen and llama.cpp for the research comparison. |
| Public repository | Link the owner-authorized public snapshot and confirm the runnable README, reproducibility commands and attribution. |
| Hosted demo | Add the verified sample-only URL after HTTPS approval. Link the judge instructions from the repository for local two-file processing. |
| Video demo | Link the owner-narrated actual application demo after recording and approval. |
| Cover and gallery | Use a real source-review screenshot as the proposed cover. Add conflict review, handoff and mobile screenshots from the design gallery. |
| Owner and team fields | Fill from the owner's actual Devpost account details. |
| Entrant eligibility | Owner confirms current enrollment at an accredited institution and age eligibility before submission. [Official eligibility rules](https://ai-for-medicine.devpost.com/rules) |
| Submission deadline | December 4, 2026 at 11:45 PM EST. [Official rules](https://ai-for-medicine.devpost.com/rules) |
