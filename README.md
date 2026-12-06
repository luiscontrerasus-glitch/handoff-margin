# Serlen

**Review hospital discharge instructions against the original source.**

Serlen turns fictional discharge packets into source-linked logistics tasks. A reviewer can compare contradictory instructions, hold work with missing prerequisites, and approve eligible tasks before assigning them to a fictional caregiver.

[Try Serlen](https://handoff-margin-demo.onrender.com/) · [Watch the captioned demo](https://www.youtube.com/watch?v=7nhwlkBTOsc) · [Read the research report](docs/m56-research.md) · [Judge walkthrough](docs/release/judge-guide.md)

![Serlen review workspace with the original passage highlighted beside the appointment decision](web/gallery/04-source-linked-review.png)

## Try the workflow

Select **Open sample packet** and open Harbor Home. Trace an appointment to its highlighted passage, compare the two destinations for a travel form, and see why equipment pickup stays on hold. Approve the eligible appointment and use **Handoff** to assign it. The **Playground** reruns constrained fictional variations outside the handoff, and the **Research Lab** presents the published evaluation and errors.

The hosted demo uses bundled fictional documents, disables uploads and arbitrary notes, and gives each visitor a separate in-memory workspace that expires after 30 minutes. The loopback-only local workspace also accepts one or two fictional text-layer PDFs or UTF-8 TXT files and stores workspace state in SQLite. [Architecture and safety boundaries](docs/architecture.md) · [Deployment configuration](render.yaml)

## How it works

```mermaid
flowchart LR
    A["Fictional PDF or TXT"] --> B["Parse lines and source spans"]
    B --> C["Propose logistics tasks"]
    C --> D["Deterministic v3 packet-wide checks"]
    D --> E["Show evidence and hold unresolved tasks"]
    E --> F["Human approval"]
    F --> G["Assign, track, and print handoff"]
```

The verifier links related passages using identifiers and context, checks actor and scope, and inspects corrections, missing fields, dependencies, and conflicts. Each task points to exact parsed text. The server requires explicit approval before assignment.

## Evaluation

| Evaluation | Eligible tasks retained | Incorrect ready outputs |
| --- | ---: | ---: |
| Original development, 24 fictional packets | 28/28 | — |
| Original held-out, 30 fictional packets | 1/35 | 4 |
| M5.6 paired cohort, 18 fictional packets, v2 | 13/19 | 10 |
| M5.6 paired cohort, same 18 packets, v3 | 16/19 | 1 |

The original held-out drop exposed poor generalization. The v2/v3 comparison uses a separate paired cohort. In that cohort, all 52 v3 cited spans matched the source text, while 47 supported their matched claims. Qwen improved candidate recall from 30/32 to 32/32 and left final v3 decisions unchanged. V3 still surfaced one staff-only directive as ready, missed two eligible tasks, and held one eligible task.

All cohorts were small and synthetic. Reference labels were provisional and Codex-assisted, with no independent human or clinical validation. Serlen is a logistics research prototype. Unresolved instructions require clarification from the care team.

## Run locally and reproduce

Install Node.js 24. Use **24.14.1** for frozen archive verification.

```sh
npm ci --ignore-scripts
npm run preview:review
```

Open [the local workspace](http://127.0.0.1:4178). The [Harbor Home PDF](benchmark/demo-v3/harbor-instructions.pdf) and [TXT update](benchmark/demo-v3/harbor-updates.txt) are bundled examples. Run `npm run preview:demo` for the sample-only host configuration.

```sh
npm test
npm run typecheck
npm run benchmark:verify-held-out
npm run benchmark:research-v3 -- verify benchmark/results/m56-new-cohort
```

The archive verification commands run offline with installed dependencies and no inference credentials. `npm run test:browser` also requires Chrome. [Protocol](benchmark/PROTOCOL.md) · [Original held-out archive](benchmark/results/m5-held-out/README.md) · [M5.6 archive](benchmark/results/m56-new-cohort/README.md)

## Attribution

Luis Contreras conceived and directed the project, reviewed its research and product decisions, and recorded the demo. OpenAI Codex substantially assisted architecture, implementation, testing, synthetic benchmark preparation, evaluation tooling, and documentation. [Full attribution and third-party credits](ATTRIBUTION.md) · [MIT license](LICENSE)
