# Handoff Margin judge guide

The video records the **local research workspace** uploading two fictional Harbor Home documents. The **hosted demonstration** uses that same bundled packet. The hosted server disables uploads and free-text notes to protect visitor privacy and limit resource use.

## Try the hosted demonstration

1. Open the hosted link in the Devpost entry and select **Open sample packet**. Your browser gets a separate session that expires after 30 minutes.
2. In **Review**, select **Compare evidence** on the green travel form to see two conflicting destinations. The transfer board is also held while clearance is pending.
3. Compare the appointment with its cited passages and approve it for the fictional handoff. In **Handoff**, choose a fictional caregiver, assign the task, and mark it complete.

## Reproduce the upload shown in the video

From the repository root with Node.js 24 installed, run:

```sh
npm ci --ignore-scripts
npm run preview:review
```

Open `http://127.0.0.1:4178`. Upload the bundled [Harbor Home PDF](../../benchmark/demo-v3/harbor-instructions.pdf) and [desk update TXT](../../benchmark/demo-v3/harbor-updates.txt), confirm they are fictional, and select **Analyze packet**. Use fictional inputs only. [Local setup and troubleshooting](../../README.md)

## Reproduce the final comparison

Use the frozen research runtime, Node.js 24.14.1, with the lockfile dependencies installed:

```sh
npm run benchmark:research-v3 -- verify benchmark/results/m56-new-cohort
```

The archive verifies checksums and recomputes scores without model inference. The final synthetic cohort used provisional developer-audited labels and had no independent annotation or clinical validation. The frozen verifier surfaced one staff-only directive as household-ready. [Full research report](../m56-research.md) · [Final archive and commands](../../benchmark/results/m56-new-cohort/README.md)
