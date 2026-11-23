# Proposed M5 freeze

**For approval.** The held-out suite remains outside the implementation workflow. This proposal uses only the 24 developer-reviewed synthetic development packets. The application still uses the original local classifier. The proposal concerns which configuration to evaluate as the primary system in M5.

## Configurations

| Role | Proposed configuration |
| --- | --- |
| Primary | `rule_only` from the [M4 configuration manifest](../benchmark/results/m4-development/configuration.json). Rule candidates from `src/hybrid.ts`, using the new logistics grammar and packet index. Each candidate passes through the unchanged core evidence and contradiction checks in `src/pipeline.ts`. There are no model weights, prompts, or randomness in this configuration. |
| Paired comparator | `complete` from the same manifest. Original `local-softmax-v1`, 49 published training examples, 180 ordered SGD passes, learning rate 0.18, abstention threshold 0.42, and the same deterministic verifier. |
| Secondary systems | The normalized-input hybrid and the paired unverified and verified Qwen systems, as defined in the manifest. Qwen uses the pinned Q4_K_M weight, prompt hash, llama.cpp build, and generation settings in the manifest. The secondary systems cannot replace the primary during the evaluation. |
| Shared inputs and gates | Node.js 24.14.1, PDF.js 5.4.449, Zod 4.6.7, and the committed dependency lock. UTF-8 TXT and text-layer PDF, one or two documents, up to 2 MiB each and 12 pages per PDF. Existing human approval boundaries remain in the application. |

At approval, pin the clean Git commit, the normalized-LF implementation digests from `configuration.json`, the dependency lock, and the evaluator archive version. The index, rule grammar, and verifier are part of the frozen system. Changes require a fresh declared evaluation version.

## Blinded annotation and custody

1. A steward prepares a target of 30 fictional packets, aiming for at least 18 if reviewer time is limited. Use fresh scenario and source-template families. Keep raw documents, review labels, and any generator answer keys separate. The frozen extraction runner receives only document bytes and identifiers.
2. The steward checks each test source family against every tag in the [M4 development manifest](../benchmark/results/m4-development/corpus.json), and checks exact byte and normalized-text hashes. Flag high lexical similarity for manual review, including three-word shingle Jaccard similarity of 0.5 or higher. Inspect the nearest development neighbors and compare the roles, instructions, and conflicts to catch lightly paraphrased scenarios. Record the adjudication without sending held-out material to the development team.
3. Two human annotators independently read the original synthetic documents and mark action kind, entity, visit identifier, material fields, exact evidence, expected eligibility, and clarification reasons. Label duplicated evidence as alternatives only when each passage independently supports the same task. Keep annotators blind to each other's files, any generator answer key, and system output. A separate adjudicator resolves discrepancies, records rationale, and freezes the final labels. Record reviewer roles and pre-adjudication agreement.
4. If two independent annotators are unavailable, commission or generate fresh synthetic cases in a separate context under the steward's control. Have a separate label audit work from the documents and rubric before seeing outputs. Record which participants were independent. If one person or tool must fill both roles, describe the result as synthetic, separately audited labels and record the remaining dependency. Reserve clinical-review wording for actual clinician review.

## Prespecified analysis

- Primary harm proxy: number of wrongly eligible assertions per 100 packets and raw count. Each emitted eligible task is counted once if unsupported or unresolved. Also report the number of distinct packets affected.
- Co-primary usefulness: supported eligible tasks retained out of all gold-ready tasks. Report explicitly blocked valid tasks and omitted valid tasks separately. The proposed advancement criterion is zero observed wrong eligibility for rule-only, with ready-task retention at least as high as that of the paired original classifier on those packets. This is a research decision criterion for the synthetic evaluation.
- Compare primary and paired systems on identical documents and gold definitions. Report the paired changes in both primary measures and descriptive 95% percentile intervals from 10,000 scenario-family bootstrap draws with seed `20261122`. Report group counts and show unaided raw counts. Citation and issue detection metrics, stage-level errors, and timing are secondary. Distinguish simulated eligibility interventions from any human approval event.
- Before execution, prespecify which formats are in scope for primary scoring. Keep genuine parse failures in the evaluation log with their input family and outcome. Report any lost gold-ready tasks and affected packets. Use a separate parser-challenge slice for intentionally unsupported inputs such as scans with no text layer. No undocumented exclusions after viewing predictions.
- Record the private split manifest and source and label hashes before one frozen run. Save predictions, timing, metrics, and ledger with checksums. Keep the development report and this proposed configuration unchanged. Treat fixes following the held-out run as exploratory unless measured on a new untouched cohort.
