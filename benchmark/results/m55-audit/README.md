# Post-hoc M5 failure ledger

`npm run benchmark:audit-m5` reads the immutable M5 predictions and labels and regenerates the two machine-readable files here. The [ledger](gold-stage-ledger.jsonl) has one row per gold assertion and original system. It records source spans, original candidate matches, the frozen source index, the output and decision, material field and evidence differences, and the stage traced from those records. [Summary](summary.json) · [Interpretation](../../../docs/m55-investigation.md)

The alternate one-to-one matcher is a diagnostic on archived predictions. It uses the historical matching identity, field and span definitions. The M5 results remain at their original paths and do not depend on this audit.
