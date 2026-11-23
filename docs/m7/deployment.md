# Handoff Margin deployment preparation

The repository has two entry points. Run `npm run preview:review` for the local, single-user research workspace. Run `npm run preview:demo` to rehearse the sample-only public design on loopback. Both use the same evaluated v3 code and backend handoff transitions. The hosted design computes the bundled Harbor Home analysis once at startup and refuses visitor uploads and free-text clarification notes.

The [final release checklist](../release/release-report.md) recommends a native Node service on Render Free and lists the public HTTPS approval gates. The Dockerfile remains available for a container-based rehearsal.

```mermaid
flowchart LR
  Local[Local reviewer] --> Loop[Loopback upload workspace]
  Loop --> V3[Frozen deterministic v3]
  Loop --> Disk[Single-user SQLite file]
  Synthetic[Bundled Harbor Home PDF and TXT] --> V3
  V3 --> Seed[Read-only Harbor Home seed]
  Visitor[Demo visitor] --> Edge[TLS and traffic limits]
  Edge --> Demo[Sample-only server]
  Seed --> Demo
  Demo --> A[Cookie A · SQLite in memory]
  Demo --> B[Cookie B · SQLite in memory]
```

## Rehearse before enabling public ingress

1. Run `npm ci --ignore-scripts`, then `npm run preview:demo`. Open `http://127.0.0.1:4179` in two independent browser profiles. The first may complete a handoff while the second sees a fresh packet. A reload in the first profile preserves the handoff until its session expires. The browser QA tests exercise this path locally.
2. On a machine with a running Docker engine, run `docker build -t handoff-margin-demo .` from the repository root. The image runs as the unprivileged Node user and packages sample fixtures, app source, and static assets. Start a private container with `docker run --rm --name handoff-margin-demo handoff-margin-demo`. From a separate terminal, use `docker exec handoff-margin-demo node -e "fetch('http://127.0.0.1:4179/api/workspace').then(r => r.json()).then(console.log)"` and verify an empty `sampleOnly` workspace. This loopback-only container smoke test needs no published ports. [Official Node image](https://hub.docker.com/_/node)
3. After deployment authorization, choose the host and canonical public HTTPS origin. Set `HANDOFF_DEMO_ORIGIN` to the exact origin, for example `https://demo.example.com`, and set `PORT` if the platform requires a different internal port. Route HTTPS through an ingress that preserves the public `Host` and restrict direct access to the app port. Keep a single replica for this event demo. Apply edge limits to request rate, request body size and duration, including the session-opening route. Use a read-only container and avoid persistent mounts. Leave the local upload server off the public network.
4. Before sharing the URL, verify `Secure`, `HttpOnly`, `SameSite=Strict`, and host-only cookie behavior over HTTPS. Repeat the two-browser workflow through the actual ingress. Check public upload rejection, original-file access across sessions, no-cache API replies, and accessibility at mobile widths. Use the locally runnable release and demo video as the submission fallback if this verification is pending.

The demo caps sessions at 64 per process and expires them 30 minutes after creation. A restart clears session state. A flood of otherwise valid session creations can occupy the cap, so the edge rate limit is an availability dependency. No real patient information, accounts, clinical notes, or production storage are part of the public design.

## Publication order

1. Confirm the GitHub owner, repository name, and authorization. Follow the [final release checklist](../release/release-report.md) to publish the prepared snapshot. Verify the README, frozen archives, attribution, and CI from `main`. The workflow runs checks and has read-only repository permissions. [GitHub repository setup](https://docs.github.com/en/repositories/creating-and-managing-repositories/creating-a-new-repository)
2. Obtain separate deployment authorization and complete the ingress rehearsal above before sharing a hosted URL.
3. Finish and approve the real-voice demo and English captions. After upload authorization, use **Unlisted** visibility and verify the processed video and captions signed out. [YouTube visibility](https://support.google.com/youtube/answer/157177) · [Caption upload](https://support.google.com/youtube/answer/2734796)
4. Add verified links and team information to the [Devpost draft](../m6/devpost-draft.md). Obtain submission authorization. The deadline is December 4, 2026 at 11:45 PM EST. [Official rules](https://ai-for-medicine.devpost.com/rules)
