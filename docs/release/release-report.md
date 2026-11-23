# Handoff Margin release handoff

The approved M7 application and frozen research pipeline are the release baseline. The README, [judge guide](judge-guide.md), and [Devpost draft](../m6/devpost-draft.md) identify the recorded upload as local and the hosted demonstration as sample-only.

## Hosting and cost

Choose **Render Free**, one native Node web service on its assigned `onrender.com` address. Expected hosting cost is **$0** within the free allowance with no payment method attached and no paid resources selected. The free service has 750 shared instance-hours per workspace per month and may suspend on quota exhaustion. After 15 idle minutes it can sleep, with a cold start of about a minute. An instance restart clears current demo sessions. Use only the bundled service, with no database, disk, custom domain, API key, or additional provider. [Render Free limits and costs](https://render.com/docs/free)

| Setting | Value |
| --- | --- |
| Blueprint | [`render.yaml`](../../render.yaml), Free plan, manual deploys, one instance by default |
| Runtime | Node.js `24.22.3`, pinned security release |
| Build | `npm ci --omit=dev --ignore-scripts` |
| Start | `node scripts/preview-demo.ts`, with `HANDOFF_DEMO_ORIGIN` set from Render’s `RENDER_EXTERNAL_URL` by the Blueprint |
| Health | `GET /api/workspace`, using the assigned canonical `Host`. Health checks do not create sessions |
| Ingress | Render-managed HTTPS and one forwarded app port. Check provider traffic controls before sharing the URL |

The native recipe avoids Docker. The [Dockerfile](../../Dockerfile) uses the same Node version and only packages required runtime files. Docker Engine was unavailable locally, so a container build remains unverified. [Render Blueprint reference](https://render.com/docs/blueprint-spec) · [Assigned Render environment variables](https://render.com/docs/environment-variables) · [Node security release](https://nodejs.org/en/blog/release/v24.22.3)

## Tests completed

- Built a fresh, lockfile-only production install on Windows with the portable, checksum-verified Node.js 24.22.3 release and production dependencies. Tested the production tree behind a private loopback HTTPS proxy with a test certificate and real Chrome.
- Verified separate `Secure`, `HttpOnly`, `SameSite=Strict`, host-only cookies and isolated databases. A controlled server clock retained the session at 29:59 and expired it at 30:00. Reload retained state within the session, and a backend restart cleared it.
- Confirmed server-side rejection of uploads, free-text notes, incorrect origins, and cross-session access. The bundled PDF matched the original bytes. Internal files and SQLite paths returned 404. Approval of held work and assignment before approval were rejected. Repeated completion added no duplicate history.
- Verified `no-store`, content and framing policy, attachment headers, malformed or oversized sample request rejection, timeout and connection settings, and mobile keyboard evidence navigation at 320 px. The browser made no third-party requests. The application caps concurrent sessions at 64 per process. The M7 suite covers cap exhaustion. Public availability also depends on effective ingress throttling.

The public deployment and application checks use Node.js 24.22.3. The original M5 replay enforces Node.js 24.14.1 and rejects later versions. The [CI workflow](../../.github/workflows/checks.yml) switches to the original version for the offline archive replays.

## Publication material

The local release snapshot uses the audited tracked tree and a new Git history, preserving the source and archived benchmark files. The private development history contains non-noreply author information and stays outside the publication snapshot. The preparation audit scanned tracked paths and blobs, known credential formats, local path markers, database signatures, and available encoded fixture documents. The datasets are project-authored fictional cases, with provenance recorded in the research archives. Consult [M7 verification](../m7/release-readiness.md) for the approved implementation and tests.

The proposed project license is [MIT](../../LICENSE), subject to your release approval. [Dependency and AI credits](../../ATTRIBUTION.md) identify upstream licenses, including the bundled fonts. The repository includes the same frozen benchmark files and replay instructions. Historical commit references in the research records describe the private development lineage and remain part of the archival record.

## Release steps and live gates

1. Approve the license, intended GitHub owner and repository name, and the prepared snapshot. Create an empty public GitHub repository when authorized. From the prepared `public-snapshot` directory, run `git remote add origin https://github.com/OWNER/REPOSITORY.git` and `git push -u origin main`. Verify the uploaded tree and the GitHub Actions run. GitHub Actions awaits its first hosted run.
2. After separate deployment authorization, create the Free web service from the Blueprint with auto-deploy off. Confirm the dashboard shows Free, no payment method for this project, and no extra resources. Confirm Node 24.22.3, the assigned hostname, healthy Linux startup, and acceptable cold-start behavior. [Render deploy controls](https://render.com/docs/deploys) · [Render HTTP health checks](https://render.com/docs/health-checks)
3. Before sharing the public URL, verify the trusted certificate, HTTP-to-HTTPS redirect, canonical host handling, and health route on Render itself. Repeat the two-browser isolation check, cookie inspection, upload and note denials, source download, mobile handoff, restart, and cache-header inspection through the actual edge. Confirm Render’s ingress protects availability for the session-opening route and only exposes the intended port. Render documents inbound throttling, but the effective thresholds and app-level suitability are still unverified. Use the local setup and video if the hosted gate cannot be met on Free. [Render web ingress](https://render.com/docs/web-services) · [Render inbound throttling guidance](https://render.com/docs/troubleshooting-deploys)
4. With separate upload authorization, publish the approved demo video as **Unlisted** with the final captions and verify playback signed out. Add the repository and video links to the Devpost draft, plus the hosted URL after ingress approval. Review the draft and obtain submission authorization. The hackathon requires the runnable public repository and demo video. The deadline is December 4, 2026 at 11:45 PM EST. [YouTube visibility](https://support.google.com/youtube/answer/157177) · [Official hackathon rules](https://ai-for-medicine.devpost.com/rules)
