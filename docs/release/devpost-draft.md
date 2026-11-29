# Devpost draft · Serlen

**Tagline**

Source-linked review for discharge and caregiver handoffs.

**Short description**

A fictional discharge workspace that shows the original evidence behind each logistical task, holds conflicting or incomplete instructions, and lets a reviewer approve and assign work to a simulated caregiver. The playground runs the verifier live. The Research Lab opens up the archived results and errors.

## Inspiration

A family can leave the hospital with the follow-up time in one document, the pickup details in another, and two different offices listed for the same form. I wanted a way to turn that paperwork into a usable plan while making it easy to check every instruction against its source.

## What it does

The demo includes six fictional packets, from straightforward follow-up logistics to a rescheduled visit and an equipment pickup with an unresolved prerequisite. Review shows the exact passages behind each task. Conflicts and missing information stay on hold, and the clarification center gathers the questions and excerpts a reviewer would need to take back to the care team.

After a person approves an eligible task, they can assign or reassign it to a fictional caregiver, see the source-backed timing on a timeline, and mark it complete. The printable handoff lists approved work and unresolved questions in separate sections. The hosted demo uses bundled fictional documents and isolated 30-minute sessions. Its server disables document uploads and free-text notes. Local research mode supports one or two fictional text-layer PDF or TXT files.

The playground reruns the deterministic verifier when visitors change a predefined instruction. Try adding a conflicting date or changing a prerequisite, then inspect what happened to eligibility and what evidence the verifier used. The Research Lab shows the archived configurations, counts, and source examples, including cases where the verifier failed.

## How it works

PDF.js and a UTF-8 parser turn each document into page and line records with source digests and character ranges. The pipeline proposes logistical actions, then checks the original packet for scoped identifiers, destinations, dates, times, corrections, cancellations, and prerequisites. The workflow needs an explicit human approval before assignment and blocks changes for instructions with unresolved findings. The deterministic v3 verifier powers the demo. Node.js, TypeScript, Zod, SQLite, and a browser interface provide the workflow around it.

The playground accepts bounded choices drawn from fictional templates and keeps its results outside the visitor's handoff. The Research Lab reads a static snapshot derived from sealed archives. Qwen was evaluated as an experimental extractor and comparator.

## Evaluation

The experiments scored eligible-task retention against provisional source-linked labels, counted incorrect eligibility outputs per packet, and distinguished omitted and withheld tasks. Citation validity measures exact original text. Citation support measures whether the span justifies the corresponding claim. The reproduction scripts rescore archived predictions offline.

| Evaluation | Eligible tasks retained | Incorrect eligibility outputs |
| --- | ---: | ---: |
| Original rules, development | 28/28 | 0 across 24 packets |
| Original rules, original held-out | 1/35 | 4 across 30 packets |
| v2 rules, separate paired M5.6 cohort | 13/19 | 10 across 18 packets |
| v3 rules, same paired M5.6 cohort | 16/19 | 1 across 18 packets |

The original held-out result exposed a generalization failure. On a separate 16-packet M5.5 cohort, v2 increased retention from 5/20 to 18/20 and incorrect eligibility from four to five. The final paired comparison ran both versions on the same 18 new packets, containing 31 documents, 32 annotated tasks, and 19 eligible tasks. The protocol and implementation were sealed before case authoring. Provisional labels were sealed before inference.

Across the paired cohort, incorrect eligibility was 55.6 per 100 packets for v2 and 5.6 for v3. v3 matched 30/32 gold tasks, at 30/31 precision. For citations, 52/52 spans matched the source text and 47/52 supported their matched claims. v3 detected 4/4 annotated contradictions with 4/6 correct flags. Adding Qwen raised proposal recall from 30/32 to 32/32 but did not improve v3’s final eligibility decisions or task precision and recall. One of 18 Qwen requests timed out and remained in the evaluation.

With the pinned research runtime, run `npm run benchmark:research-v3 -- verify benchmark/results/m56-new-cohort`. The repository includes the inputs, provisional labels, model outputs, checksums and error ledgers. [Research report](https://github.com/luiscontrerasus-glitch/handoff-margin/blob/main/docs/m56-research.md) · [Archives](https://github.com/luiscontrerasus-glitch/handoff-margin/tree/main/benchmark/results)

## Who benefits, and who could be harmed

Family caregivers and discharge coordinators could benefit from clearer ownership of logistical work and easier access to its source. A reviewer could also miss an omitted task, misunderstand a hold, or act on an instruction meant for facility staff. In the paired evaluation, v3 surfaced one staff-only printing task as household-ready, held one eligible task, and missed two more. The research prototype uses fictional documents only. Unresolved instructions require care team clarification. It provides no diagnosis, medication recommendations, or treatment changes.

## Limitations

The datasets are small, synthetic, and provisionally labeled with Codex assistance. The labels and results received no independent human or clinical validation. Scenarios and caregiver assignments are simulated. Exact citations alone do not establish the intended actor or clinical authority.

## With another month

I would evaluate actor attribution and document scope on independently annotated, legally usable discharge materials, with qualified adjudication and appropriate privacy safeguards. I would also measure how reliably first-time reviewers notice an incorrect decision and find the evidence behind a hold.

## AI and attribution

I conceived and directed the project and set the product, design, and research priorities. OpenAI Codex substantially assisted with architecture, implementation, testing, evaluation tooling, synthetic examples, provisional labels, and documentation. A pinned Qwen model and llama.cpp were used for research comparisons. Full model, code, data, dependency, and font attribution is included in the public repository.

## Try the demo

Select **Open sample packet**. Compare the travel form’s two destinations and the held equipment clearance, then approve the source-linked appointment, assign a fictional caregiver, and open Timeline or Print full handoff. Try the playground and open the archive in Research Lab.

**Built with** TypeScript, Node.js, SQLite, PDF.js, Zod, HTML, CSS, Playwright. Qwen and llama.cpp for experimental research comparisons.

| Submission field | Value to use after approval |
| --- | --- |
| Public repository | https://github.com/luiscontrerasus-glitch/handoff-margin |
| Hosted demo | https://handoff-margin-demo.onrender.com/ |
| Video | [FINAL UNLISTED VIDEO URL] after owner narration, caption timing, and playback review |
| Cover | Updated desktop source review showing a verified task beside the original evidence |
| Gallery | Updated home, grouped conflict, playground, timeline, and Research Lab. Use the approved brand in every upload. |
| Eligibility | Owner confirms age 14 or older, current enrollment at an accredited institution, and eligible team details before submission. |

The event requires a runnable public repository, at least 60 seconds of end-to-end demo footage, evaluation and attribution. The deadline is December 4, 2026 at 11:45 PM EST. [Official rules](https://ai-for-medicine.devpost.com/rules)
