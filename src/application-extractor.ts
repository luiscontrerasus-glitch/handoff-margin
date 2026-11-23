import type { Extractor } from './contracts.ts';
import { extractRuleCandidates } from './hybrid.ts';

export const applicationExtractor: Extractor = {
  name: 'indexed-logistics-rules-v2',
  async predict(documents) { return extractRuleCandidates(documents); },
};
