import type { scoreArchive } from '../src/evaluation.ts';

type Report = ReturnType<typeof scoreArchive>;
type System = Report['systems'][number];
type Handoff = System['rows'][number]['handoff'];

function randomFrom(seed: number) {
  // Mulberry32, with arithmetic restricted to unsigned 32-bit state.
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    n ^= n + Math.imul(n ^ (n >>> 7), 61 | n);
    return ((n ^ (n >>> 14)) >>> 0) / 2 ** 32;
  };
}

const ratio = (numerator: number, denominator: number) => ({ numerator, denominator, value: denominator ? numerator / denominator : null });
const medianInterval = (draws: number[]) => {
  if (!draws.length) return null;
  const ordered = draws.toSorted((a, b) => a - b);
  return [ordered[Math.floor((ordered.length - 1) * 0.025)]!, ordered[Math.floor((ordered.length - 1) * 0.975)]!];
};

function totals(rows: Handoff[]) {
  return { packets: rows.length, affectedPackets: rows.filter(({ wrongEligible }) => wrongEligible > 0).length,
    wrong: rows.reduce((sum, { wrongEligible }) => sum + wrongEligible, 0),
    retained: rows.reduce((sum, row) => sum + row.retained, 0), ready: rows.reduce((sum, { goldReady }) => sum + goldReady, 0),
  };
}

function findings(system: System) {
  const types = ['contradiction', 'cancellation', 'supersession', 'missing_detail', 'ambiguity:condition', 'ambiguity:other'];
  return Object.fromEntries(types.map((type) => {
    const selected = Object.entries(system.findings).filter(([category]) => type === 'ambiguity:other'
      ? category.startsWith('ambiguity:') && category !== 'ambiguity:condition'
      : category === type || category.startsWith(`${type}:`));
    const matched = selected.reduce((sum, [, counts]) => sum + counts.recall.numerator, 0);
    return [type, { precision: ratio(matched, selected.reduce((sum, [, counts]) => sum + counts.precision.denominator, 0)),
      recall: ratio(matched, selected.reduce((sum, [, counts]) => sum + counts.recall.denominator, 0)) }];
  }));
}

export function describeHeldOut(report: Report, { replicates, seed }: { replicates: number; seed: number }) {
  const primary = report.systems.find(({ system }) => system === 'rule_only');
  const comparator = report.systems.find(({ system }) => system === 'complete');
  if (!primary || !comparator) throw new Error('Primary or paired system is missing.');
  const names = [...new Set(primary.rows.map(({ scenarioFamily }) => scenarioFamily))].sort();
  const grouped = report.systems.map(({ rows }) => names.map((group) => rows.filter(({ scenarioFamily }) => scenarioFamily === group).map(({ handoff }) => handoff)));
  const random = randomFrom(seed);
  const paired = { wrongPer100: [] as number[], retained: [] as number[] };
  const draws = report.systems.map(() => ({ wrongPer100: [] as number[], retained: [] as number[] }));
  const primaryIndex = report.systems.indexOf(primary);
  const comparatorIndex = report.systems.indexOf(comparator);
  for (let draw = 0; draw < replicates; draw += 1) {
    const sample = names.map(() => Math.floor(random() * names.length));
    const outcomes = grouped.map((groups) => totals(sample.flatMap((group) => groups[group]!)));
    const frequencies = outcomes.map(({ wrong, packets, retained, ready }) => ({ wrongPer100: 100 * wrong / packets, retained: ready > 0 ? retained / ready : null }));
    for (const [index, study] of frequencies.entries()) {
      draws[index]!.wrongPer100.push(study.wrongPer100);
      if (study.retained !== null) draws[index]!.retained.push(study.retained);
    }
    const rules = frequencies[primaryIndex]!;
    const model = frequencies[comparatorIndex]!;
    paired.wrongPer100.push(rules.wrongPer100 - model.wrongPer100);
    if (rules.retained !== null && model.retained !== null) paired.retained.push(rules.retained - model.retained);
  }
  const systems = report.systems.map((study, index) => {
    const overall = totals(study.rows.map(({ handoff }) => handoff));
    return { system: study.system, ...overall, wrongPer100: study.metrics.wrongEligiblePer100,
      noEligibleSlice: totals(study.rows.filter(({ handoff }) => handoff.goldReady === 0).map(({ handoff }) => handoff)),
      readyCoverage: study.metrics.retained, wrongPer100Interval: medianInterval(draws[index]!.wrongPer100),
      retainedInterval: medianInterval(draws[index]!.retained), findingGroups: findings(study),
    };
  });
  return { bootstrap: { unit: 'scenarioFamily', groups: names.length, groupNames: names, replicates, seed }, systems,
    pairedPrimaryMinusOriginal: {
      wrongPer100: { difference: primary.metrics.wrongEligiblePer100.value - comparator.metrics.wrongEligiblePer100.value, interval: medianInterval(paired.wrongPer100) },
      retained: { difference: primary.metrics.retained.value === null || comparator.metrics.retained.value === null ? null : primary.metrics.retained.value - comparator.metrics.retained.value,
        interval: medianInterval(paired.retained) },
    }, advancementCriterionMet: primary.metrics.wrongEligiblePer100.numerator === 0 && (primary.metrics.retained.value ?? -1) >= (comparator.metrics.retained.value ?? 0),
  };
}
