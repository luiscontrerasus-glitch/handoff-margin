# Handoff Margin · Demo script

Target **3:25**. Record in the project owner's real voice after script approval. Use actual Chrome footage of the loopback workspace and the committed research figure. The competition publishes a 60-second minimum and asks judges whether the system works in the first minute. Aim to show the results by 0:30 and the highlighted reporting time by 0:45. [Official rules](https://ai-for-medicine.devpost.com/rules) · [Judging criteria](https://ai-for-medicine.devpost.com/#judging-criteria)

## Prepare the take

Start a fresh local preview with a separate database. Use a 1440×980 or larger browser viewport at 100% zoom. Have `harbor-instructions.pdf` and `harbor-updates.txt` in the same file picker folder. Keep the original comparison figure and the reproducibility commands ready in separate tabs. The gallery provides framing references. Perform and record the actual interactions in order. Pause briefly on the source highlights and use readable captions. Replace any failed take with a fresh run. [Demo packet](../../benchmark/demo-v3) · [Browser gallery](gallery/index.html) · [Research figure](../figures/m56-frozen-comparison.svg)

## Storyboard and narration

### 0:00–0:25 · The problem and the real upload

**On screen** Hold on the homepage for the first sentence. At about 0:07 open the file picker. Select both files together and pause on their names. Confirm the files are fictional, click **Analyze packet** around 0:23, and keep the transition in view. Leave a natural pause during the file selection and while the packet loads.

> After discharge, a family might have an appointment to arrange, a form to deliver, and equipment to collect. I started Handoff Margin to make those instructions easier to check and hand off. I’ll start with two fictional files, the discharge instructions and a later update.

### 0:25–0:53 · What supports the follow-up

**On screen** Click **Ready**, then **View evidence** on the Beacon Annex follow-up. Pause on the exact reporting time, 09:40, and the location. Open the original PDF text tab to show its filename and page, then return to the linked passages.

> Here’s the Beacon Annex follow-up. I can check the date, entrance, and reporting time against the original packet. The reporting time, nine forty, comes from its own line. The workspace marks the task ready for review. I still check the source and make the approval decision.

### 0:53–1:29 · Two reasons to withhold work

**On screen** Switch to **Clarify** and select **Compare evidence** in the green travel form conflict. Point at the Lobby Office and East Lobby highlights. Under the Lobby Office alternative, expand **Record clarification**. Record the fictional scheduling desk as the source and “The desk will confirm which destination applies.” Save and show that both alternatives are still held. Compare evidence for the transfer board and pause on the pending clearance line.

> The green travel form is different. One document sends it to the Lobby Office. The other says East Lobby. I can see both passages and record that the care team needs to confirm where it goes. The task stays held. The transfer board is also held. The separate update says clearance is still pending.

### 1:29–2:03 · Build and complete the handoff

**On screen** Return to **Ready**, reopen the follow-up’s evidence and click **Approve task**. Switch to **Handoff**, choose fictional caregiver Avery Chen, and click **Assign task**. Open **Review history**, then **Mark completed**. Briefly hold on the completed task and history.

> I’ve checked the follow-up against the source, so I’ll approve it for the handoff. Now I can assign it to Avery, our fictional caregiver. After the task is done, I can mark it complete. The history keeps the approval, assignment, and completion together, so the next person can see what happened.

### 2:03–2:54 · The failure and the paired experiment

**On screen** Show the M4/M5 rows of `research-story.md`, including cohort labels. Then show the M5.6 frozen comparison figure and keep both denominators visible. Briefly show the offline verification commands and the archived error ledger.

> The first version looked perfect on the development tasks. It retained all 28 eligible tasks. Then we ran the same rules on unseen packets. They retained just one of 35, and marked four outputs ready that shouldn’t have been. The next version found more useful tasks, but still put too many wrong ones in the ready queue.
>
> We changed verification to check the whole packet for missing details, cancellations, contradictions, and prerequisites. On the same 18 new synthetic packets, v3 retained 16 of 19 eligible tasks, up from 13 with v2. Incorrect eligibility outputs dropped from ten to one. The archived comparison can be reproduced offline.

### 2:54–3:25 · What remains and why it matters

**On screen** Show the staff-only case in the error analysis, then finish on a clean screenshot or live view of the source-linked workspace. Keep the prototype label visible.

> One staff-only instruction still appeared ready for a household. V3 also withheld one eligible task and missed two. The study used small, fictional test sets and Codex-assisted labels, with no independent human annotation or clinical validation. The held-out test showed us what the development score hid. That’s why I want both the handoff and its failures to be easy to inspect.

## Edit and approval notes

- Confirm the storyboard before recording. The owner delivers the voiceover and can tune the phrasing at rehearsal.
- Preserve visible delays, holds, and the approval sequence. Use cuts between steps or screens to fit the runtime, with the start of the upload and first evidence shown at normal speed.
- Keep the comparison figure labeled **synthetic** and the original M5 failure visible. Credit the project owner for conception and direction, Codex for substantial development and evaluation assistance, and Qwen as a research comparator. Keep the research prototype label visible through the closing shot.
- Once authorized, check the final link, captions, readable evidence at playback size, and the first-minute action against the submission rules.
