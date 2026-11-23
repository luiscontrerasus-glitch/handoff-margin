# CareRelay M6 review kit

**Working title** · CareRelay, source-linked discharge logistics

**One sentence** · CareRelay turns fictional discharge logistics into a reviewable handoff, showing the original evidence and holding actions when the packet leaves a material detail unresolved.

## Demonstration packet

Use the Harbor Home demo outside the research cohorts. Start the opt-in v3 preview with `$env:CARERELAY_EXPERIMENTAL_V3 = '1'` and `npm run preview:review`. Select **Open sample packet**, or upload both fictional files and check the synthetic confirmation. The workspace shows one ready appointment and three items requiring clarification. [Household instructions](../benchmark/demo-v3/harbor-instructions.txt) · [Desk updates](../benchmark/demo-v3/harbor-updates.txt)

1. Open **Compare evidence** on the green travel form. Its two source copies name Lobby Office and East Lobby. Both highlighted passages are visible on desktop.
2. Open the equipment pickup. The original instruction references reservation HH-92. The second document keeps its clearance pending. Record a fictional clarification if time permits, leaving the task held.
3. Open the Beacon Annex follow-up. Verify the separate `Reporting time: 09:40` in the original source. Approve the task, switch to **Handoff**, assign it to Avery Chen, and mark it complete. Reopen the history to display each human action.

![Desktop capture of the synthetic v3 workspace showing both form destinations](figures/m56-desktop.png)

The mobile capture shows the same workspace with the pending clearance selected and the evidence panel stacked beneath review. [Mobile screenshot](figures/m56-mobile.png)

## Storyboard for approval

| Time | Visual and narration |
| --- | --- |
| 0:00–0:15 | Open on the app and original sources. Establish that this is a research prototype for coordinating fictional logistics, with human approval before handoff. |
| 0:15–0:32 | Show M4 development at 28/28 retained and frozen M5 at 1/35, with four incomplete items incorrectly eligible. Explain how the poor held-out result changed the design. |
| 0:32–0:52 | Upload or open the Harbor Home demo. Select the conflicting travel form. Highlight both original destinations and the clarification message. |
| 0:52–1:12 | Select the equipment pickup. Follow HH-92 into the clearance record and highlight `Clearance status: pending.` |
| 1:12–1:37 | Open the appointment evidence. Show the clock field in the original. Approve, assign, complete, and reopen the simulated review history. |
| 1:37–2:02 | On the new M5.6 cohort, show v2 and v3 retention rising from 13/19 to 16/19 and wrong eligibility falling from 10 to one across 18 packets. Name the remaining staff-role error. Explain that Qwen added proposals without improving the final outcome. |
| 2:02–2:20 | Show `benchmark:research-v3 -- verify`, source and label provenance, and the owner-directed use of Codex. Finish with the limits of the fictional experiments. |

Record only after owner approval of the interface and research narrative. Use silent live screen capture of the tested workflow with narration and captions. The current PNGs are screenshots from actual Chrome interactions.

[Frozen-comparison figure](figures/m56-frozen-comparison.svg) · [Research report and remaining errors](m56-research.md)

## Devpost outline for owner review

- **Inspiration.** A discharge packet can contain mismatched times, destinations and prerequisites. Families need to know which logistical task is grounded and what to clarify.
- **What it does.** Show one complete appointment and two situations held for clarification. Explain who can review, approve and assign in the demo.
- **How it works.** Describe text-layer parsing, exact offset and digest checks, typed fields, packet-wide context, contradiction handling and the SQLite event history. Identify Qwen as an optional research baseline.
- **What changed after testing.** Lead with the M5 generalization failure. Show the v2 coverage gain and higher wrong-ready count, then present the frozen v3 result and actual remaining failure modes.
- **How to reproduce.** Link the benchmark reports, source and label provenance, offline command, predictions, error ledger, component runtimes, and exact implementation freeze.
- **Limitations and next steps.** Describe the small synthetic cohorts, the lack of independent clinical annotation, language and format boundaries, and opportunities for an independently adjudicated test.
- **Attribution.** The owner defined the objective, constraints and direction. Codex assisted implementation, testing, synthetic source and label drafting, error analysis and documentation. The controlled Qwen experiment uses the pinned external weights and llama.cpp runtime in the attribution file. [Attribution](../ATTRIBUTION.md)

## Schedule through December 4

| Dates | Owner review and remaining work |
| --- | --- |
| Nov 23–25 | Review the frozen comparison, representative error cases, and the demo screens. Decide which engine to show in the synthetic demo and whether to authorize any default change. |
| Nov 26–30 | Refine the approved narrative and check keyboard, mobile and contrast behavior of the exact demo flow. Verify the report claims against the archives. If independent reviewers are available, record a separate source audit with explicit reviewer provenance. |
| Dec 1–3 | After interface and narrative approval, record the storyboard, add captions, prepare the Devpost draft and replay the offline benchmark from a clean checkout. Review links, attributions, and the approved disclosure scope. |
| Dec 4 | Reserve time to verify the final materials and obtain owner authorization ahead of 11:45 PM EST. |
