# Serlen

**AI for Medicine Hackathon · Deterministic v3 · fictional discharge documents**

Serlen is a research prototype for turning fictional discharge instructions into source-linked logistical tasks. Review the original evidence, hold conflicting or incomplete work, and approve eligible tasks before assigning them to a fictional caregiver. The timeline and printable handoff keep approved work and unresolved questions visible.

The first build covers adult hospital-to-home appointment logistics, paperwork, and equipment coordination. One packet contains one or two English documents. Clinical instructions stay in the source for consultation with the care team. See [the safety boundaries](docs/architecture.md#clinical-safety-and-privacy).

The project owner conceived and directed the work. OpenAI Codex substantially assisted implementation, testing, synthetic benchmark preparation, evaluation tooling and documentation. [Full attribution](ATTRIBUTION.md)

## Try the demo

Open the [fictional demo](https://handoff-margin-demo.onrender.com/) and select **Open sample packet**. Explore six scenarios, then try a change in the **Playground**. **Research Lab** shows the original held-out failure, a separate paired comparison, and archived examples. [Judge guide](docs/release/judge-guide.md) · [Product screenshots](https://handoff-margin-demo.onrender.com/design-review/)

Download the [3:02 silent demo](https://github.com/luiscontrerasus-glitch/handoff-margin/releases/download/serlen-demo/Serlen-Demo-Silent.mp4) and [timed narration script](https://github.com/luiscontrerasus-glitch/handoff-margin/releases/download/serlen-demo/Serlen-Narration-3m02s.txt).

## Quick start

Install a current Node.js 24 release and run this from the repository root. Use Node.js 24.14.1 specifically for the frozen archive checks described below. Chrome is required only for browser tests.

```sh
npm ci --ignore-scripts && npm run preview:review
```

Open [the local workspace](http://127.0.0.1:4178) and select **Open sample packet**. The fictional Harbor Home case includes an appointment, a conflicting destination, and a pending equipment prerequisite. **Review** shows exact source highlights and approval gates. **Handoff** shows fictional assignment and completion. The original [PDF](benchmark/demo-v3/harbor-instructions.pdf) and [TXT update](benchmark/demo-v3/harbor-updates.txt) can also be uploaded locally.

## Local and hosted demonstrations

The hosted demo and video use **bundled fictional packets**. Uploads and arbitrary notes are disabled server-side. Browser sessions use a separate in-memory workspace and expire 30 minutes after creation. The playground accepts predefined choices, reruns both versions with deterministic v3, and keeps experiments outside the handoff.

Use `npm run preview:demo` for the [local sample-only demo](http://127.0.0.1:4179). Use `npm run preview:review` for local fictional PDF/TXT upload and fictional provenance notes. The local workspace stores its single-user state in SQLite and binds to loopback. [Judge instructions](docs/release/judge-guide.md) · [Deployment configuration](render.yaml)

## Review materials

| Document | Contents |
| --- | --- |
| [Research and scope](docs/research.md) | Official rules, comparable systems, and the recommended pivot |
| [Architecture and safety](docs/architecture.md) | Pipeline, evidence, decision rules, and workflow |
| [Benchmark protocol](benchmark/PROTOCOL.md) | Sampling, annotations, matching, metrics, and baselines |
| [Interface design](docs/interface.md) | Screen layout, interactions, accessibility, and demo sequence |
| [Milestones and risks](docs/plan.md) | Dates, deliverables, exit checks, and contingency decisions |
| [Historical naming notes](docs/naming.md) | Three candidate names and preliminary collision findings |
| [M1 verification](docs/milestone-m1.md) | Observed smoke results, local runtime, and current limits |
| [M2 verification and development stress report](docs/milestone-m2.md) | Decision rules, observed baseline comparisons, and error analysis |
| [M3 local workflow and model experiment](docs/milestone-m3.md) | Browser checks, comparative results, and limitations |
| [M4 results and error analysis](docs/milestone-m4.md) | Full 24-packet comparison, extraction changes, and remaining gaps |
| [M5 research report](docs/research-m5.md) | Frozen five-way comparison on 30 held-out packets, limitations, and reproduction |
| [M5.5 investigation and v2](docs/m55-investigation.md) | Source-level failure audit, post-hoc improvements, and new-cohort results |
| [M5.6 context-aware verification](docs/m56-research.md) | Frozen v3 comparison, previous research, remaining errors and reproducibility |
| [M6 design and submission checkpoint](docs/m6/checkpoint.md) | Local gallery, QA and approval steps |
| [M6 research narrative](docs/m6/research-story.md) | Frozen evidence, limitations, and offline reproduction |
| [Historical M6 demo script](docs/m6/demo-script.md) | Harbor Home walkthrough and owner narration |
| [Serlen Devpost draft](docs/release/devpost-draft.md) | Expanded project story, archived results, and pending narration |
| [Historical M6 Devpost draft](docs/m6/devpost-draft.md) | Earlier submission draft |
| [M7 release readiness](docs/m7/release-readiness.md) | Security and usability audit, verification, and final screenshots |
| [Final release checklist](docs/release/release-report.md) | Hosting, costs, tests, and publication gates |
| [Proposed M5 freeze](docs/m5-freeze-proposal.md) | Candidate configuration, blinded annotation, and approval gate |
| [Attribution](ATTRIBUTION.md) | Current AI assistance, fixture provenance, and references |

## Open the local workspace

```sh
npm ci --ignore-scripts
npm run preview:review
```

Open `http://127.0.0.1:4178` in your browser. Open the Harbor Home sample packet, or upload one or two fictional PDF or TXT files. Select a task's evidence to compare the original sources. Approve eligible tasks in Review, then use Handoff to assign or complete them. The packet picker reopens prior work, including saved decisions and original document downloads. The current screenshot gallery is available at `http://127.0.0.1:4178/design-review/`.

Evidence highlights exact parsed text, identified by original file and page. The original file is available through **Download original**. Upload accepts text-layer PDFs and UTF-8 text. The loopback-only workspace stores fictional data in `artifacts/local/workspace.sqlite`. New packets use the unchanged deterministic v3 research pipeline by default. The sources panel shows the engine used for each packet, including earlier saved outputs. Clarification records preserve provenance and leave the original task decision in place. The frozen evaluation still includes a staff-only directive surfaced as household-ready.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Workspace is unavailable | Leave the preview command running and use the exact loopback URL printed in the terminal. `CARERELAY_PREVIEW_PORT` overrides the local workspace port. `PORT` overrides the sample-only demo port. |
| A file is rejected | Choose one or two nonempty, distinct synthetic files of at most 2 MiB each. PDFs need selectable text on each page and support up to 12 pages. TXT needs UTF-8. Files are limited to 150 lines and 3,000 characters per line. Confirm the fictional-data checkbox for the current selection. |
| A packet has no supported tasks | Open the source tabs to inspect the original instructions. The prototype extracts only supported types of discharge logistics. |
| A sample-only session expired | Select **Open sample packet** to start a fresh session. A reload resumes an unexpired session in the same browser. |
| A browser test cannot launch | Install Chrome or set `CARERELAY_BROWSER_CHANNEL` to another installed Playwright-compatible Chromium channel. Automated and archive verification commands run without Chrome. |

## Run the extraction pipeline

With Node.js 24, run these commands from this folder.

```sh
npm ci --ignore-scripts
npm run extract -- --smoke
npm run typecheck
npm test
npm run benchmark:check
npm run benchmark:replay
npm run benchmark:stress
npm run benchmark:score
npm run check
```

For the full M4 comparison, run `npm run benchmark:development`. This uses the captured local Qwen outputs and runs the remaining systems locally. `npm run benchmark:verify-development` verifies the committed archive and reproduces its metrics and error ledger offline. [Development archive](benchmark/results/m4-development/README.md)

For M5, run `npm run benchmark:verify-held-out` with Node.js 24.14.1. The verifier checks the exact frozen runtime and dependencies and reproduces the scores, grouped uncertainty intervals, and error ledger offline for the original 30 packets. The frozen engine and ground truth were committed before inference. The synthetic references are provisional and developer-reviewed. [M5 research report](docs/research-m5.md) · [Held-out archive](benchmark/results/m5-held-out/README.md)

For M5.5, use `npm run benchmark:audit-m5` to regenerate the task-stage failure ledger. Run `npm run benchmark:research-v2 -- verify benchmark/results/m55-development` to reproduce the exposed-cohort development results and the separate recipient sensitivity analysis. Run `npm run benchmark:research-v2 -- verify benchmark/results/m55-new-cohort` to replay the frozen first run on the new cohort. Set `CARERELAY_WORKSPACE_ENGINE=v2` or `CARERELAY_WORKSPACE_ENGINE=m5` before launch to use the compatibility preview for that engine. [M5.5 protocol](docs/m55-protocol.md) · [New cohort source and label provenance](benchmark/research-v2/new-cohort/provenance.md) · [New cohort archive](benchmark/results/m55-new-cohort/README.md)

For M5.6, run `npm run benchmark:research-v3 -- verify benchmark/results/m56-new-cohort` to reproduce the final new-cohort comparison offline. The v3 upload integration test compares parsed originals, candidates, tasks, verification findings, eligibility decisions, and detailed context decisions against the evaluator on all 34 shared packets. The Harbor Home sample is a separate fictional demonstration. [M5.6 archive](benchmark/results/m56-new-cohort/README.md) · [Demo instructions](docs/m6/demo-script.md)

The `extract` command is a research entry point for the original classifier. The smoke run creates two text-layer PDFs in memory, parses them and three text documents, trains the classifier on the committed synthetic training lines, and prints each packet's results. Read the per-packet predictions and findings in `artifacts/local/extraction.json`. Run `npm run extract -- --synthetic example.pdf addendum.txt` to analyze a different fictional packet with this comparator. It runs locally on CPU using one or two documents.

Run `npm run test:browser` with Chrome installed to verify the real workflows at desktop and mobile sizes. The tests use isolated databases, real synthetic file uploads, and loopback servers. They save screenshots to `artifacts/local/`.

The smoke packets are engineering checks. The replay command checks verifier decisions against the saved prediction archive without inference. Benchmark labels are provisional, with no independent human or clinical annotation. See the [benchmark protocol](benchmark/PROTOCOL.md) for offline rescoring and held-out custody.

## License and credits

[MIT license](LICENSE) for the original project work. Bundled fonts and third-party components retain their own licenses. [Attribution and dependency credits](ATTRIBUTION.md)
