import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const json = (path) => JSON.parse(read(path));
const groups = [
  ['m4-development', 'Original development', 'Development and exposed examples'],
  ['m5-held-out', 'Original held-out', 'Unseen at the original evaluation'],
  ['m55-development', 'M5.5 development replay', 'Exposed to developers'],
  ['m55-new-cohort', 'M5.5 synthetic cohort', 'New at its original evaluation'],
  ['m56-exposed', 'M5.6 exposed replay', 'Previously exposed examples'],
  ['m56-new-cohort', 'M5.6 paired evaluation', '18 new packets at the original run'],
];

const ratio = ({ numerator, denominator }) => ({ numerator, denominator });
const fields = ({ kind, date, time, location, phone, status, expectedState }) => ({ kind, date, time, location, phone, state: status ?? expectedState });

export function buildResearchData() {
  const cohorts = groups.map(([id, label, scope]) => {
    const path = `benchmark/results/${id}`;
    const archive = json(`${path}/metrics.json`);
    const systems = archive.systems.map(({ system, metrics, denominators, errors }) => ({
      id: system,
      retained: ratio(metrics.retained),
      incorrect: ratio(metrics.wrongEligiblePer100),
      blocked: ratio(metrics.falseBlocked),
      omitted: { numerator: errors.valid_omitted, denominator: denominators.goldReady },
      citationValidity: ratio(metrics.citationValidity),
      citationSupport: ratio(metrics.citationSupport),
    }));
    return { id, label, scope, path, packets: archive.packetCount ?? archive.packets, systems };
  });
  const ledger = new Map();
  const predictions = new Map();
  function sources(id, packet) {
    if (!predictions.has(id)) predictions.set(id, json(`benchmark/results/${id}/predictions.json`).packets);
    const row = predictions.get(id).find(({ id }) => id === packet);
    if (!row) throw new Error(`Missing archived packet ${packet}`);
    return row;
  }
  const cases = [
    ['m5-held-out', 'rule_only', 'm5-01', 'unsupported_eligible', 'An original eligibility error', 'The system marked the task ready while dropping the reporting time in the source. The rubric requires the material details to match.'],
    ['m56-new-cohort', 'v3_rules', 'v3n-15', 'unsupported_eligible', 'Staff work reached household review', 'The surrounding source assigns the instruction to facility staff. v3 classified the action as household-ready.'],
    ['m56-new-cohort', 'v3_rules', 'v3n-13', 'valid_blocked', 'A valid task was held', 'v3 attached conflicting recipient evidence to an independent bring instruction.'],
    ['m56-new-cohort', 'v3_rules', 'v3n-09', 'valid_omitted', 'A valid task was missed', 'The extraction step did not emit the travel label task, so verification had nothing to review.'],
  ].map(([cohort, system, packet, category, title, explanation]) => {
    if (!ledger.has(cohort)) {
      ledger.set(cohort, read(`benchmark/results/${cohort}/errors.jsonl`).trim().split(/\r?\n/).map(JSON.parse));
    }
    const row = ledger.get(cohort).find((entry) => entry.extractor === system && entry.packetId === packet && entry.errorCategory === category);
    if (!row) throw new Error(`Missing archived error ${packet}/${category}`);
    return {
      cohort, system, packet, category, title, explanation,
      expected: row.expectedTask ? fields(row.expectedTask) : { state: row.expectedState },
      actual: row.actualTask ? fields(row.actualTask) : { state: row.actualState },
      sourceEvidence: row.sourceEvidence,
      documents: sources(cohort, packet).documents,
    };
  });
  const packet = sources('m56-new-cohort', 'v3n-01');
  const expected = json('benchmark/research-v3/cohort/labels.json').find(({ packetId }) => packetId === packet.id)?.tasks.find(({ id }) => id === 'caspian');
  const actual = packet.systems.v3_rules.tasks.find(({ visitId }) => visitId === expected?.visitId);
  if (!expected || !actual || JSON.stringify(fields(expected)) !== JSON.stringify(fields(actual))) throw new Error('The archived success no longer matches its label');
  cases.unshift({
    cohort: 'm56-new-cohort', system: 'v3_rules', packet: packet.id, category: 'matched',
    title: 'Time matched across documents',
    explanation: 'The same visit reference links the follow-up in the calendar to the separate clock confirmation. The archived prediction matches the label for this task.',
    expected: fields(expected), actual: fields(actual), sourceEvidence: expected.evidence, documents: packet.documents,
  });
  return { cohorts, cases };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = new URL('web/research-data.json', root);
  const expected = `${JSON.stringify(buildResearchData(), null, 2)}\n`;
  if (process.argv[2] === '--write') writeFileSync(file, expected);
  else if (readFileSync(file, 'utf8').replaceAll('\r\n', '\n') !== expected) throw new Error('Research Lab data differs from the archived data. Run this script with --write.');
}
