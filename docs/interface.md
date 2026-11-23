# Interface design

## One review workspace

Open on a single fictional hospital discharge packet. A compact header has the working wordmark, current packet name, and a visible **Synthetic example** label. The primary flow is **Open example → Review packet → Care handoff**. The first screen offers one action and a simple document list.

```text
CareRelay                         Sample discharge   Synthetic example

Review discharge instructions                               Open handoff

Needs clarification                         Source
┌────────────────────────────────────┐      ┌────────────────────────────┐
│ Follow-up date                     │      │ Discharge instructions     │
│ Nov 27 and Nov 29 are both listed.  │      │ Page 1                     │
│ [Compare sources] [Copy question]  │      │ … follow-up on Nov 27 …    │
└────────────────────────────────────┘      │                            │
Ready to review                             │ Clinic scheduling note    │
┌────────────────────────────────────┐      │ Page 1                     │
│ Print a copy of the visit summary  │      │ … follow-up on Nov 29 …    │
│ [View source]  [Approve task]      │      └────────────────────────────┘
└────────────────────────────────────┘
```

On desktop, keep the task list and reading pane side by side. Clicking a field or citation moves focus to its exact source passage and retains adjacent text. A conflict opens both excerpts with document labels and page numbers. An explicit close action returns focus to the originating card. On narrow screens, put the same excerpts directly under the selected card so the task and evidence can be compared in one reading flow. Support keyboard review, readable zoom, visible focus, and explicit feedback when a packet is unreadable or a handoff is empty.

In **Care handoff**, list approved logistics tasks by assignee, show unassigned tasks, and allow assignment or marking complete. Preserve a short evidence link on each task. Display the unresolved count with a route back to the clarification queue. Use a small visible history for assignment and completion events so the next family member can tell who acted and when.

## Visual direction

- Warm off-white canvas `#F8F6F0`, dark navy ink `#172A38`, deep teal action color `#0B6158`, and amber brown `#8A4B08` for text on a pale alert surface. Test final text and control contrast in context. Communicate status through a label and icon as well as color.
- Use a generous reading column, 16–18 px body text, clear line height, bold section headings, and a single humanist sans family such as Source Sans 3 with system fallback. Use whitespace, quiet borders, and document highlights to establish hierarchy. Keep the document and task content as the focal point.
- Use responsive semantic HTML with large controls, visible keyboard focus, accessible dialog and disclosure behavior, and no decorative imagery or animations. Target WCAG 2.2 AA and verify representative screens manually and with automated checks. [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

## Demo and usability

In the first 60 seconds, open a distinct fictional packet, show extracted tasks, inspect the two conflicting excerpts, copy the clarification question, approve and assign the supported task, and show the assigned item in the handoff. Explain in the recording if extraction uses a recorded replay. Use the remaining video to demonstrate a missing detail and give the held-out result with its scope and a failure example.

If participants are available, ask them to identify which date needs clarification, locate both sources, and assign a valid task. Record completion and wrong attempts, plus time and comments. Use original synthetic scenarios and report the number and roles of participants. Keep those observations distinct from benchmark accuracy.
