# Serlen release handoff

Serlen is the public name of the expanded fictional discharge logistics demo. The existing public repository and service retain their original URL slugs. The older M6 gallery, draft, and research narrative document that milestone. [Public GitHub repository](https://github.com/luiscontrerasus-glitch/handoff-margin) · [Hosted demo](https://handoff-margin-demo.onrender.com/) · [Current screenshots](https://handoff-margin-demo.onrender.com/design-review/)

## Hosting and verification

The demo uses one native Node web service on Render Free. The deployment recipe installs production-only locked dependencies with `npm ci --omit=dev --ignore-scripts`, runs Node 24.22.3, and sets the canonical origin from the assigned HTTPS address. The health route is `GET /api/workspace`. Automatic deploys are disabled. [Render configuration](../../render.yaml) · [Render Free limits](https://render.com/docs/free)

The hosted app exposes only bundled fictional packets and bounded comparison choices. Visitor state is isolated in memory, expires after 30 minutes, and is cleared by restart. Hosted visitors cannot upload arbitrary documents or submit free-text notes. Local research mode uses a separate loopback entry point and accepts synthetic input. [Judge guide](judge-guide.md) · [Local setup](../../README.md)

The recorded demo follows the bundled-packet flow through source review, the live playground, an approved caregiver handoff, and the archived evaluation. An earlier video and draft show the local upload route. The reproducibility commands use Node 24.14.1 for the frozen archives. [Research report](../m56-research.md) · [Public attribution](../../ATTRIBUTION.md)

## Submission handoff

Review the [Serlen Devpost draft](devpost-draft.md). Record the owner narration, align English captions with the spoken recording, verify playback and the research figures, then add the approved Unlisted video link. The owner confirms entrant eligibility, team details, and the final submission. The deadline is December 4, 2026 at 11:45 PM EST. [Official hackathon rules](https://ai-for-medicine.devpost.com/rules)
