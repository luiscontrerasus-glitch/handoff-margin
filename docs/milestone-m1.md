# M1 · Local extraction and evidence linking

## Verified behavior

The M1 run processed three original synthetic packets with five documents, including two text-layer PDFs. The model proposed ten source lines. One exact duplicate was merged, one historical instruction was rejected, and the remaining eight assertions yielded three tasks eligible for human review and five assertions requiring clarification.

| Packet | Observed result |
| --- | --- |
| Appointments | Two dates attached to the same explicit visit identifier were withheld with citations to both documents. A separate paperwork task stayed eligible. |
| Equipment | A phone instruction without its referenced number was withheld. The same paperwork instruction appearing in both documents became one task with two citations. |
| Uncertainty | An undated appointment and a relative Friday appointment were withheld. A matching quotation from a historical section did not pass semantic verification. |

Eleven automated tests passed. They covered unsupported actions with matching quotations, invented dates and phone values, wrong pages and stale hashes, partial quotes, invalid inputs, conflicting and missing details, duplicate handling, model failures, timeouts, and provisional label validation. The CLI supports local file inputs. `npm run benchmark:replay` reproduced every saved task and finding across all three smoke packets from archived candidates.

## Model and runtime

`local-softmax-v1` is a CPU-only supervised multiclass logistic regression model using unigram and bigram features and an exclusion class. Training starts with zero weights, uses a fixed example order, and records a SHA-256 digest of its 49 original synthetic examples. Its decision threshold is a model score used for abstention. The separate verifier checks the source line against the logistics grammar and validates the proposed date and phone against the literal source. No model weights are downloaded and inference makes no API calls.

One Windows run on Node.js 24.14.1 with a Ryzen 9 8945HS measured 106 ms for model training, 2,259 ms for the first packet including PDF.js startup, and 20 ms and 1 ms for the next two packets. The process reported peak RSS of 122 MiB. These are local run measurements. The model's scope and new-layout generalization remain to be measured.

## Benchmark readiness and next milestone

The label format records packet and template families, task assertions, material fields, accepted evidence, readiness, linked findings, and reviewer status. The sample smoke labels are provisional and the sample packets were built for engineering verification. No independently reviewed held-out set has been scored. The starter model inherits the narrow phrasing of its synthetic training examples.

M2 will extend deterministic checks to cancellations, superseding notes, conditions, entity ambiguity, and referenced fields across lines. Current evidence is line-based and supports straightforward text PDFs. Complex layouts, OCR, and guarantees about antecedents or document precedence are outside this implementation. M3 will add the browser upload, source viewer, explicit approval, and persistent assignment workflow.
