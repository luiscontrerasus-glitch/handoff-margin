# Serlen · Judge guide

1. Open the [hosted demo](https://handoff-margin-demo.onrender.com/) and select **Open sample packet**. In Harbor Home, check the Beacon Annex appointment's reporting time against the original source.
2. Select **Compare evidence** on the green travel form. Open **Clarification center** to read the question about the pending equipment clearance.
3. Approve the appointment in **Review**. Select **Open Handoff**, assign a fictional caregiver, and open **Timeline**. Use **Print full handoff** to see how approved tasks and unresolved questions appear separately.
4. From Home, select **Try the playground**. In **Move an appointment**, change the date or add a conflicting date. The verifier runs on both fictional document versions and shows the resulting evidence and status.
5. From Home, select **View benchmark results**. Compare the original held-out result to the separate paired v2/v3 evaluation and inspect the archived staff-only error.

The hosted demo uses six bundled fictional packets. Each visitor's workspace is isolated and expires after 30 minutes. The hosted server disables uploads and free-text notes. Assignments are simulated. The [3:02 silent walkthrough](https://github.com/luiscontrerasus-glitch/handoff-margin/releases/download/serlen-demo/Serlen-Demo-Silent.mp4) shows this bundled-packet workflow. If the hosted demo is waking after a period of inactivity, give the page a moment to load and then open a fresh sample packet.

To process your own fictional files locally, install the locked dependencies and run `npm run preview:review`. Open `http://127.0.0.1:4178` and upload one or two fictional text-layer PDF or TXT files. The public README lists the original Harbor Home sample files and the offline benchmark commands.

The evaluation uses small synthetic cohorts, provisional Codex-assisted labels, and no independent human or clinical validation. [Research report](https://github.com/luiscontrerasus-glitch/handoff-margin/blob/main/docs/m56-research.md)
