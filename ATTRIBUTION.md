# Attribution

| Item | Use |
| --- | --- |
| Project direction | The project owner conceived and directed the project, set the technical direction, research questions, development priorities, safety boundaries and design goals, and approved milestone decisions. |
| OpenAI Codex | Researched public sources and drafted the planning documents, M1–M5 implementation and evaluation code, browser and automated tests, synthetic corpora, and provisional developer-reviewed annotations under the project owner's direction. For M5, Codex authored the fictional sources and labeled and audited them in successive pre-inference passes. No independent human or clinical review occurred. |
| M5.5 AI-assisted work | Codex audited the archived M5 failures, implemented v2, developed automated and browser tests, and authored and source-audited the new provisional synthetic cohort in successive stages. The owner directed the work and authorized the synthetic fallback. No independent annotator or clinician reviewed the labels. |
| M5.6 AI-assisted work | The owner defined the verification and comparison requirements. Codex implemented v3, drafted novel synthetic sources and provisional labels in separate stages, captured actual browser screenshots, ran the frozen comparison, and drafted the report and demo storyboard. No independent annotator or clinician reviewed the new labels. |
| M6 AI-assisted work | Codex implemented the approved v3 integration and visual design, added parity and browser checks, captured the six browser states, investigated candidate name collisions, and drafted research and presentation materials under the owner's direction. The demo script is prepared for the owner's real voice. |
| M7 and release AI-assisted work | Codex implemented and tested the sample-only hosting boundary, audited the publication snapshot, and prepared the deployment configuration and judge instructions. The owner approved the application and froze the research pipeline. |
| Serlen expansion | The owner directed product scope, usability, and brand approval. Codex implemented the additional fictional packets, bounded verification playground, timeline, print export, archive-backed Research Lab, and usability tests under the owner's direction. The product fixtures are separate from the frozen benchmark cohorts. |
| Synthetic data | `benchmark/model/training-v1.json`, `benchmark/smoke/packets.json`, and `benchmark/fixtures/dev-draft-001.json` contain original fictional text. The smoke labels and development fixture are provisional. Independent annotation is pending. |
| `local-softmax-v1` | In-repository multiclass logistic regression implementation trained on the committed synthetic training lines. |
| PDF.js `5.4.449` | Text-layer PDF parsing ([Apache-2.0](https://github.com/mozilla/pdf.js/blob/master/LICENSE)). |
| Zod `4.6.7` | Runtime schemas ([MIT](https://github.com/colinhacks/zod/blob/main/LICENSE)). |
| TypeScript `5.9.3` and `@types/node` `24.10.1` | Strict typechecking ([TypeScript license](https://github.com/microsoft/TypeScript/blob/main/LICENSE.txt) and [DefinitelyTyped license](https://github.com/DefinitelyTyped/DefinitelyTyped/blob/master/LICENSE)). |
| Playwright `1.65.1` | Desktop and mobile-sized Chrome workflow tests ([Apache-2.0](https://github.com/microsoft/playwright/blob/main/LICENSE)). |
| DM Sans and Instrument Serif | Locally served webfonts. The SIL Open Font License files are included with the [web fonts](web/fonts). [DM Sans](https://github.com/googlefonts/dm-fonts) · [Instrument Serif](https://github.com/Instrument/instrument-serif) |
| Inter and Manrope | Locally served variable fonts from Fontsource 5.2.8 for the refined interface. The SIL Open Font License files are included with the [web fonts](web/fonts). [Inter](https://rsms.me/inter/) · [Manrope](https://github.com/sharanda/manrope) |
| Harbor Home demo | The project-authored fictional scenario is separate from the evaluation cohorts. The demo PDF reproduces the synthetic instruction text. [Demo sources](benchmark/demo-v3) |
| Qwen3-4B-Instruct-2507 | Controlled local comparison, in a pinned Bartowski Q4_K_M quantization. The model weights are local experiment inputs. [Qwen model card and Apache-2.0 license](https://huggingface.co/Qwen/Qwen3-4B-Instruct-2507) · [Quantization](https://huggingface.co/bartowski/Qwen_Qwen3-4B-Instruct-2507-GGUF) |
| llama.cpp `b12633` | Official Windows CPU and Vulkan runtimes used in staged local experiments. M5 used the pinned Vulkan build. [Release and MIT license](https://github.com/ggml-org/llama.cpp/releases/tag/b12633) |
| External references | Research and design references are linked in the [research](docs/research.md), [architecture](docs/architecture.md), and [interface](docs/interface.md) documents. |

Record further models, datasets and applicable use terms, reused code and licenses, and AI-assisted work as adopted. Direct and transitive dependency versions are in the npm lockfile.

The [project license](LICENSE) covers original project work. Bundled fonts retain their SIL Open Font License terms. Third-party libraries and research tools retain the terms cited above or included in their distributions.
