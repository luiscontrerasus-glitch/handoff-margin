import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { taskKinds, taskKind } from './contracts.ts';
import type { Candidate, Extractor, SourceDocument, TaskKind } from './contracts.ts';
import { citeLine } from './documents.ts';
import { normalizedCandidateText, surfaceFields } from './logistics.ts';

const labels = [...taskKinds, 'exclude'] as const;
type Label = typeof labels[number];
const trainingSchema = z.array(z.tuple([z.union([taskKind, z.literal('exclude')]), z.string().min(1)]));
const epochCount = 180;
const learningRate = 0.18;
const minimumConfidence = 0.42;
export const classifierConfiguration = { epochs: epochCount, learningRate, minimumConfidence, trainingExamples: 49, optimizer: 'ordered-softmax-sgd' } as const;

function features(text: string): string[] {
  const normalized = text.toLowerCase().replace(/^\s*visit [\w-]+\.\s*/, '').replace(/\d+/g, 'NUM');
  const words = normalized.match(/[a-z]+|NUM/g) ?? [];
  const bigrams = words.slice(1).map((word, index) => `${words[index]} ${word}`);
  return [...new Set(['<bias>', `first:${words[0] ?? ''}`, `start:${bigrams[0] ?? ''}`, ...words, ...bigrams])];
}

function probabilities(values: Float64Array): Float64Array {
  const shift = Math.max(...values);
  const exponentials = values.map((value) => Math.exp(value - shift));
  const total = exponentials.reduce((sum, value) => sum + value, 0);
  return exponentials.map((value) => value / total);
}

export async function createLocalModel(variant: 'original' | 'normalized' = 'original'): Promise<Extractor & { trainingExamples: number; trainingDigest: string }> {
  const raw = await readFile(new URL('../benchmark/model/training-v1.json', import.meta.url), 'utf8');
  const trainingData = trainingSchema.parse(JSON.parse(raw));
  const examples = trainingData.map(([label, text]) => ({ label, features: features(text) }));
  const weights = new Map<string, Float64Array>();
  for (const example of examples) {
    for (const feature of example.features) {
      if (!weights.has(feature)) weights.set(feature, new Float64Array(labels.length));
    }
  }

  function predict(featureNames: string[]) {
    const scores = new Float64Array(labels.length);
    for (const name of featureNames) {
      const coefficients = weights.get(name);
      if (coefficients) scores.forEach((value, index) => { scores[index] = value + coefficients[index]!; });
    }
    return probabilities(scores);
  }

  for (let epoch = 0; epoch < epochCount; epoch += 1) {
    for (const example of examples) {
      const distribution = predict(example.features);
      const residual = distribution.map((value, index) => Number(labels[index] === example.label) - value);
      for (const feature of example.features) {
        const coefficients = weights.get(feature)!;
        residual.forEach((value, index) => { coefficients[index]! += learningRate * value; });
      }
    }
  }

  return {
    name: variant === 'normalized' ? 'local-softmax-v1-normalized-input' : 'local-softmax-v1',
    trainingExamples: examples.length,
    trainingDigest: createHash('sha256').update(JSON.stringify(trainingData)).digest('hex'),
    async predict(documents: SourceDocument[], signal: AbortSignal): Promise<Candidate[]> {
      const candidates: Candidate[] = [];
      for (const document of documents) {
        for (const line of document.lines) {
          signal.throwIfAborted();
          if (!line.text.trim()) continue;
          const matchingText = variant === 'normalized' ? normalizedCandidateText(line.text) : line.text;
          const distribution = predict(features(matchingText));
          const winner = distribution.indexOf(Math.max(...distribution));
          const kind: TaskKind | 'exclude' = labels[winner]!;
          if (kind === 'exclude' || distribution[winner]! < minimumConfidence) continue;
          candidates.push({ kind, evidence: citeLine(document, line), ...surfaceFields(matchingText), confidence: distribution[winner] });
        }
      }
      return candidates;
    },
  };
}
