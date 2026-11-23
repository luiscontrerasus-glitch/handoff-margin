# M7 release-readiness report

Handoff Margin is a fictional discharge-logistics prototype. The local workspace is ready for hands-on evaluation. A separate sample-only hosted entry point is prepared for a future deployment review. The M6 app styling, evaluated deterministic v3, and historical evaluation archives remain the approved baseline.

## Findings and fixes

| Priority | Finding | M7 fix or disposition |
| --- | --- | --- |
| P0 | The local database has one active packet and one packet list for the entire server. Putting that entry point behind a proxy could expose uploaded files and workflow records to other visitors. | Keep the default entry point on loopback. The hosted entry point has one expiring in-memory database per browser session, preloads the bundled fictional packet, and rejects uploads and free-text notes. Public checks cover distinct session cookies, workspace state, original document access, and authorization. |
| P0 | Simultaneous analyses could replace the current packet out of order. A completed analysis could also replace it after the client disconnected. | Gate local analysis to one packet at a time and skip the write when its response has disconnected. Keep packet storage and review transitions transactional. A controlled SQLite write failure left the preceding packet active and passed `PRAGMA integrity_check`. |
| P1 | An invalid replacement file left the old selection available under the existing confirmation. Empty-task feedback suggested a completed review. A failed initial load offered no focused recovery. | Clear stale selections and request fresh confirmation after changes, give distinct size and duplicate-file feedback, and offer an explicit connection retry. A no-task result keeps the original source passages visible. |
| P1 | A hosted session needs a reliable approval boundary and completion history. | Invoke the same backend state transitions in both modes. Verify that held tasks cannot be approved, assignment requires prior approval, repeated completion is idempotent, and a reload preserves the three recorded handoff steps within the session. |
| P2 | Longer source strings, narrow layouts, and repeated status controls warranted a legibility pass. | Keep pre-existing text wrapping, evidence focus and return controls, and use three readable summary columns at 320 px. Add a compact disclosure for the known research limitation. Instrument Serif, DM Sans, and the established cream and forest palette stay in use. |

## Security and research boundary

- **Documents and paths.** Static files use an explicit asset map. Original documents are looked up by packet and source IDs within the active store and downloaded as attachments. Upload filenames never become filesystem paths. UI source excerpts and filenames are written as text. The browser test renders literal HTML-shaped text and wraps a long passage and filename at 320 px.
- **Limits and errors.** Local intake accepts up to two 2 MiB files and enforces existing parser limits of 12 PDF pages, 150 source lines, and 3,000 characters per line. The HTTP server bounds request receipt, headers and connections. Hosted session creation is capped at 64 and expires after 30 minutes. The hosted path never parses visitor documents. A 500 response gives generic recovery copy and the log records only the error type. Existing PDF parser checks retain selectable-text requirements and disable PDF evaluation.
- **Remaining deployment risks.** Ingress-level rate limiting and port isolation are required before a public URL is shared. Otherwise repeated session creations can exhaust demo availability. The verified localhost rehearsal does not exercise a production TLS edge. The Docker Engine was unavailable on the verification machine. Build and smoke-test the supplied image and repeat the two-browser check at the real edge before opening access. The local parser has a bounded input envelope, rather than a hard execution sandbox for arbitrary PDFs.
- **Research and clinical boundary.** Frozen v3 still surfaced a staff-only directive for household review once on the final 18-packet synthetic cohort. The interface discloses this along with missed tasks. Algorithmic readiness opens human review. Approval, assignment and completion are explicit workflow events. A future correction could resolve the intended actor from section headings and explicit staff or household roles, then test a separately versioned verifier on untouched cases. Clinical use and independent clinical validation are outside this study. [Frozen report](../m56-research.md)

## Verification

An independent clone of `9dee84e` installed from the lockfile with `npm ci --ignore-scripts --offline`. On Windows with Node.js 24.14.1, npm 11.11.0 and Chrome 157, it passed strict TypeScript, fixture validation, 71 automated tests, and nine Chrome workflow tests. A separate documented local launch loaded Harbor Home and reopened an approval after a full server restart. A production-dependencies-only rehearsal started the hosted entry point, served its bundled PDF, and rejected uploads. The locked npm dependency audit reported zero advisories.

Coverage includes sample loading, real PDF/TXT upload, exact evidence links, the grouped conflict, missing inputs, empty and unsupported files, oversized selection, duplicate files and packet reuse, malformed PDF, no-supported-task and all-held states, failure and timeout recovery, an interrupted request, keyboard focus, and completed-state persistence. The browser suite also verified the final narrow-screen layout. This verification used Chrome and keyboard navigation, with no manual screen-reader session.

All six recorded evaluations replayed offline in the clean checkout. The frozen archives, parsing and evaluated v3 files match `22d093e` byte for byte. Local results cover the commands in the [GitHub check workflow](../../.github/workflows/checks.yml). The workflow itself awaits a GitHub runner.

## Final website screenshots

- [Sample-only landing](screenshots/01-bundled-demo-intake.png)
- [Desktop comparison of both cited destinations](screenshots/02-source-linked-conflict.png)
- [Completed handoff and its review history](screenshots/03-completed-handoff.png)
- [Evidence and return navigation at 320 px](screenshots/04-narrow-mobile-evidence.png)

All screenshots show the running application with the bundled fictional Harbor Home packet. [Deployment architecture and publication steps](deployment.md)
