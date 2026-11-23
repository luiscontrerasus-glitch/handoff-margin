# M6 review checkpoint

Handoff Margin is the proposed entry name in the local review build. The workspace opens to a fictional packet upload and a selectable Harbor Home example. Review pairs logistical tasks with exact highlighted passages. Handoff records human approval, assignment and completion. On mobile, evidence follows the task list and links back to the selected task. [Name checks](name-check.md)

## Review the product

Run `npm run preview:review` on Node.js 24 with the lockfile dependencies installed. Open `http://127.0.0.1:4178` and `http://127.0.0.1:4178/design-review/`. The gallery contains full-resolution captures from actual Chrome tests. [Gallery index](gallery/index.html)

| State | Browser capture |
| --- | --- |
| Desktop homepage | [Open a discharge packet](gallery/01-desktop-home.png) |
| Desktop upload | [PDF and TXT selected](gallery/02-desktop-upload.png) |
| Linked evidence | [Beacon Annex follow-up](gallery/03-source-review.png) |
| Conflict and clarification | [Lobby Office and East Lobby](gallery/04-conflict-and-clarification.png) |
| Approved handoff | [Assigned to Avery with approval history](gallery/05-approved-handoff.png) |
| Mobile review | [Pending equipment clearance](gallery/06-mobile-review.png) |

In the demo, the follow-up cites the original date, entrance and reporting time. The form shows one unresolved conflict with two destinations, each labeled with its originating document. Only submissions explicitly paired by a packet location finding and supported by the exact filed destination evidence appear together. The review total counts the group once. Either alternative can receive its own clarification record, and both retain their original decision and hold. The equipment task is held when the desk update shows clearance pending. On mobile, Compare evidence jumps to the passages and Back to task returns to the selected review item. A supported logistical task moves through human approval, assignment and completion. Completed status and history persist after reload.

## Verification

| Check | Result |
| --- | --- |
| Automated tests | 67 passed, including workflow persistence, defensive upload checks, and fixture parity. |
| Chrome workflow tests | Seven passed. Coverage includes selecting real PDF/TXT files, exact highlights, both blocked paths, direct rejection of blocked and unapproved actions, full handoff, error and retry behavior, mobile keyboard navigation, and the narrow clarification layout. |
| Frozen output parity | Default v3 matched original parsing, scored outputs and structured context decisions on all 34 shared M5.6 packets. The M5 compatibility path still matches 54 archived packets. |
| Benchmark integrity | M4, M5, both M5.5 archives, and both M5.6 archives replayed offline. The frozen implementations, cohorts, reports and result archives are identical to `395720b`. |
| Static checks | Strict TypeScript and fixture evidence validation passed. |
| Privacy and security | Loopback binding, no-store responses, content policy, same-origin writes, explicit fictional-data confirmation and server-side handoff boundaries were checked. Repo file and credential-pattern scans found no exposed credentials or patient records. Fixture provenance identifies original fictional documents. `npm audit` reported zero advisories. These checks cover the local prototype. |

Deterministic v3 is unchanged from the evaluation. A staff-only directive still surfaced as household-ready in the frozen benchmark. The app is a fictional research demo. The study has provisional Codex-assisted labels and no independent human annotation or clinical validation. [Research narrative](research-story.md) · [Frozen report](../m56-research.md)

## Before December 4

- **Nov 22–25** Review the design in the gallery and local app. Approve the entry name, cover screenshot and [3:25 narration and storyboard](demo-script.md).
- **Nov 26–29** After approval, rehearse and record the real workflow and owner narration. Verify captions, on-screen evidence, and the first minute.
- **Nov 30–Dec 2** Rehearse a fresh checkout and offline archive replay. After publication authorization, verify the public repository and video links and fill the account fields in the [Devpost draft](devpost-draft.md).
- **Dec 3–4** Confirm entrant eligibility and review the complete entry. Submit only with the owner's authorization, with a buffer ahead of **December 4, 2026 at 11:45 PM EST**. [Official rules](https://ai-for-medicine.devpost.com/rules)
