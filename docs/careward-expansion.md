# Serlen expansion

Serlen is the public name of the expanded discharge logistics demo. The project owner directed the product scope and research boundaries. OpenAI Codex implemented and tested the expansion.

## Run locally

Run `npm ci` with the repository’s supported Node 24 runtime. `npm run preview:demo` starts the sample-only version at `http://127.0.0.1:4179`. `npm run preview:review` starts the synthetic upload and local SQLite version at `http://127.0.0.1:4178`. Run `npm run typecheck`, `npm test` and `npm run test:browser` to verify the app. The browser suite uses Chrome or the installed channel named by `CARERELAY_BROWSER_CHANNEL`.

## Review path

1. Open Harbor Home. Compare the two travel-form destinations and the pending pickup clearance in their original sources.
2. In Explore, change a document field in the verification playground. Try **Test who should act** to reproduce the staff-role limitation on a newly authored fictional input.
3. Open Riverside Return. Approve the appointment and form in Review. Assign them to different fictional caregivers. In Handoff, open Timeline to compare the delivery deadline and appointment time, then switch to the caregiver view.
4. Open Clarification center to copy source-backed questions. Open the handoff print view to save a PDF of the approved tasks and separate unresolved questions.
5. In Research Lab, switch between the original held-out cohort and the later paired M5.6 cohort. Inspect both a correct context link and the archived staff-only error.

## Data and implementation boundaries

- The scenario library and playground are defined in `src/demo-explore.ts`. They use the frozen deterministic v3 parser and verifier. The examples are fictional product demonstrations kept outside the benchmarks.
- The playground accepts only enumerated changes and checks both versions. It stores no comparisons or visitor input. The per-process budget starts at 24 requests, refills one request per second, and allows up to two concurrent comparisons. Scenario analyses are cached per process and each visitor’s review events are saved separately. The shared request budget may briefly return a retry response during a burst.
- Caregivers and state changes are simulations in one isolated workspace. Hosted sessions are in-memory and expire 30 minutes after creation. Opened packets and event histories are isolated per visitor and are lost when the service restarts. Browser print/PDF saves a copy outside the session.
- The timeline supports verified dates and clock times without assigning a time zone. The deadline display covers explicit, reference-matched submission deadlines corroborated by the verifier’s cited date. Other wording may not be recognized. A due date does not assign a clock time.
- The clarification center uses deterministic finding-based questions. Copying questions or reviewing their provenance keeps the work on hold. A separate, independently reviewed care process would be required for any real-world use.
- `node scripts/build-research-lab.mjs` checks the displayed dataset against the archives. `--write` rebuilds the display snapshot. Run the offline reproduction commands in the Lab against the pinned research runtime. The original evaluation and the later paired evaluation have separate cohorts and provisional, Codex-assisted labels. The results have no independent human or clinical validation.
- The native Node and Render Free design needs no new infrastructure. Before a future rollout, repeat live HTTPS cookie and expiration checks, isolation and above-limit response checks, ingress throttling, mobile checks, and cold-start verification. Verify the release with the approved Serlen branding.

## Demo footage

Open a fictional packet by the 30-second mark. Show one live playground change with both source versions, then an approval, assignment and timeline entry. Keep the original held-out result and paired v2/v3 result in clearly separate on-screen panels. Retain the staff-role limitation and label provenance. Use the current Serlen interface in the updated demo. If the footage shows a local PDF/TXT upload, label it as local synthetic research mode. Leave the existing video in place pending review.
