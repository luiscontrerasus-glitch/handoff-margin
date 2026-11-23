# Held-out custody and preparation

M5 used the synthetic fallback. The preregistration and algorithm were committed first, followed by the fictional sources and then the separately drafted provisional labels. See the final [provenance](provenance.md), [seal](seal.json), and [evaluation archive](../results/m5-held-out/README.md). The procedure below records the independently reviewed workflow for a future cohort.

Use a steward who has no role in prompt development, model selection, or rule changes. Keep the final held-out documents, reference labels, and group assignments outside this implementation checkout until the verifier, prompt, model configuration, and scoring protocol are frozen. No held-out packet was opened or scored in M4. The [M5 freeze proposal](../../docs/m5-freeze-proposal.md) records the proposed configuration, blinded annotation process, and approval gate.

1. Build original fictional packets using template and scenario families absent from both the 14-packet diagnostic set and the 10-packet development expansion. Select fresh wording, document layouts, and cross-document structures. Include ordinary clean instructions alongside difficult cases. Do not use clinical records.
2. Give two independent human annotators the raw sources and the annotation guide. Ask them to identify required logistics, expected eligibility, explicit clauses, and required evidence without seeing model output. Preserve independent files and document any disagreements with an adjudicator. Record any partial coverage accurately.
3. Create a private manifest with packet ID, scenario family, template family, format, file digest, label status, and custody owner. Check group separation against the development manifests without sharing test text. Hold a separate presentation sample out of both sets.
4. When the configuration is finalized, record the exact Git commit, model digest and decoding settings, fixture and label digests, scorer version, metrics, baselines, exclusions, and uncertainty procedure. Generate saved predictions once. Keep per-packet outputs and error ledgers for reproducibility.

The expanded development fixtures use provisional authored labels. They do not substitute for independent annotation, clinical review, or held-out evaluation.
