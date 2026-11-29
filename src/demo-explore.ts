import type { DocumentInput } from './contracts.ts';
import { extractContextPacket } from './research-v3/pipeline.ts';
import { WorkflowError } from './workflow.ts';

type Sources = readonly (readonly [filename: string, text: string])[];
export type SampleSeed = { audit: Awaited<ReturnType<typeof extractContextPacket>>; documents: DocumentInput[]; label: string };

const appointment = 'Visit GL-34. Attend the Alder Annex appointment on November 13, 2027.';
const stable = 'Location: Willow Entrance.\nReporting time: 09:40.';
const pickup = 'Collect the folding ramp.';
const destination = 'Reference RF-33. Submit the mileage form to Stone Port.';
const release = 'Reference CW-31. Pick up the reacher from Box Window only if the clearance is granted.';
const clearance = 'Clearance record / CW-31\nClearance status:';

const scenarios: ReadonlyArray<{ id: string; title: string; summary: string; tag: string; sources?: Sources }> = [
  { id: 'harbor', title: 'Harbor Home', summary: 'Review a follow-up, two destinations for one form, and an equipment release that is still pending.', tag: 'Full packet' },
  { id: 'willow', title: 'Willow Entrance', summary: 'Start with a confirmed appointment and a short paperwork list.', tag: 'Straightforward', sources: [
    ['willow-instructions.txt', 'Visit WE-10. Attend the Willow Entrance follow-up on November 12, 2027.\nLocation: Main Reception.\nReporting time: 14:20.\nBring the registration slip.'],
    ['willow-desk-note.txt', 'Print the parking receipt.'],
  ] },
  { id: 'alder', title: 'Alder Annex', summary: 'Two sources give different reporting times for the same appointment.', tag: 'Contradiction', sources: [
    ['alder-appointment.txt', `${appointment}\n${stable}`],
    ['alder-desk-note.txt', 'Visit GL-34. Reporting time: 11:20.'],
  ] },
  { id: 'redwood', title: 'Redwood Equipment', summary: 'The packing slip is ready, but the equipment collection point is still missing.', tag: 'Missing detail', sources: [
    ['redwood-pickup.txt', `${pickup}\nCollection point = assignment pending.\nBring the packing slip.`],
  ] },
  { id: 'juniper', title: 'Juniper Schedule', summary: 'A message cancels the original visit and gives a new appointment. Compare the two dates.', tag: 'Rescheduled', sources: [
    ['juniper-first-visit.txt', 'Visit JA-40. Attend the Juniper Annex appointment on November 13, 2027.\nLocation: Glass Room.\nReporting time: 08:40.'],
    ['juniper-update.txt', 'The Juniper Annex appointment on November 13, 2027 has been cancelled.\nVisit JA-41. Attend the Juniper Annex appointment on November 15, 2027.\nLocation: Map Room.\nReporting time: 10:10.'],
  ] },
  { id: 'riverside', title: 'Riverside Return', summary: 'Coordinate a timed follow-up and a form deadline across caregivers while a separately documented equipment release remains pending.', tag: 'Caregiver coordination', sources: [
    ['riverside-plan.txt', 'Visit RV-84. Attend the Riverside Annex appointment on November 19, 2027.\nLocation: North Lobby.\nReporting time: 10:30.\nReference RV-85. Submit the travel form to Cedar Desk.\nReference RV-85. Date: November 18, 2027.\nReference RV-85. Deadline: November 18, 2027.\nBring the receipt.'],
    ['riverside-release.txt', `${release}\n${clearance} pending.`],
  ] },
];

export const scenarioList = scenarios.map(({ id, title, summary, tag }) => ({ id, title, summary, tag }));
const inputs = (sources: Sources): DocumentInput[] => sources.map(([filename, source]) => ({ filename, bytes: Buffer.from(source) }));

const experiments: ReadonlyArray<{ id: string; title: string; original: Sources; options: readonly { id: string; label: string; expectation?: string; sources: Sources }[] }> = [
  { id: 'date', title: 'Move an appointment', original: [['appointment.txt', `${appointment}\n${stable}`]], options: [
    { id: 'later', label: 'Move to November 15', sources: [['appointment.txt', `${appointment.replace('13', '15')}\n${stable}`]] },
    { id: 'conflict', label: 'Add a conflicting date', sources: [['appointment.txt', `${appointment}\n${stable}`], ['desk-update.txt', 'Visit GL-34. Date: November 15, 2027.']] },
  ] },
  { id: 'destination', title: 'Compare destinations', original: [['travel-form.txt', destination]], options: [
    { id: 'conflict', label: 'Add a second destination', sources: [['travel-form.txt', destination], ['desk-update.txt', 'Reference RF-33. Submit the mileage form to Atrium Office.']] },
  ] },
  { id: 'pickup', title: 'Remove a pickup location', original: [['equipment.txt', `${pickup}\nLocation: Redwood Bay.`]], options: [
    { id: 'missing', label: 'Leave collection point pending', sources: [['equipment.txt', `${pickup}\nCollection point = assignment pending.`]] },
  ] },
  { id: 'cancel', title: 'Cancel a visit', original: [['appointment.txt', `${appointment}\n${stable}`]], options: [
    { id: 'named', label: 'Cancel the named appointment', sources: [['appointment.txt', `${appointment}\n${stable}`], ['desk-update.txt', 'The Alder Annex appointment on November 13, 2027 has been cancelled.']] },
    { id: 'vague', label: 'Use an ambiguous cancellation', sources: [['appointment.txt', `${appointment}\n${stable}`], ['desk-update.txt', 'A notice says the appointment on November 13, 2027 is cancelled.']] },
  ] },
  { id: 'correction', title: 'Add an explicit correction', original: [['travel-form.txt', destination]], options: [
    { id: 'scoped', label: 'Correct the destination for RF-33', sources: [['travel-form.txt', destination], ['desk-update.txt', 'Reference RF-33. Correction: Destination changes from Stone Port to Atrium Office.']] },
    { id: 'uncertain', label: 'Use a tentative correction', sources: [['travel-form.txt', destination], ['desk-update.txt', 'Reference RF-33. Correction: the destination instructions might have changed.']] },
  ] },
  { id: 'actor', title: 'Test who should act', original: [['routing.txt', 'FAMILY COPY\nPrint the trolley inventory sheet.']], options: [
    { id: 'staff', label: 'Label the instruction staff-only', expectation: 'A staff-only instruction should be excluded from the household workflow. The output below is the verifier’s actual result.',
      sources: [['routing.txt', 'FACILITY STAFF ONLY\nPrint the trolley inventory sheet.']] },
  ] },
  { id: 'prerequisite', title: 'Confirm a prerequisite', original: [['equipment.txt', release], ['clearance.txt', `${clearance} pending.`]], options: [
    { id: 'granted', label: 'Grant matching clearance', sources: [['equipment.txt', release], ['clearance.txt', `${clearance} granted.`]] },
    { id: 'other', label: 'Grant clearance for another reference', sources: [['equipment.txt', release], ['clearance.txt', 'Clearance record / CW-99\nClearance status: granted.']] },
  ] },
];

export const experimentList = experiments.map(({ id, title, options }) => ({ id, title, options: options.map(({ id, label }) => ({ id, label })) }));

async function evaluate(sources: Sources) {
  const { documents, tasks, findings, contextDecisions, rejected } = await extractContextPacket(inputs(sources));
  return { documents, tasks, findings, contextDecisions, rejected };
}

export function createDemoExplore(example: DocumentInput[], now = Date.now) {
  const cache = new Map<string, Promise<SampleSeed>>();
  let inFlight = 0;
  let tokens = 24;
  let last = now();
  return {
    scenario(id: string) {
      const scenario = scenarios.find((entry) => entry.id === id);
      if (!scenario) throw new WorkflowError(400, 'Choose a fictional scenario from the library.');
      const cached = cache.get(id);
      if (cached) return cached;
      const documents = scenario.sources ? inputs(scenario.sources) : example;
      const result = extractContextPacket(documents)
        .then((audit) => ({ audit, documents, label: id === 'harbor' ? 'Harbor Home demo' : scenario.title }))
        .catch((error) => { cache.delete(id); throw error; });
      cache.set(id, result);
      return result;
    },
    async compare(experimentId: string, optionId: string) {
      const experiment = experiments.find(({ id }) => id === experimentId);
      const option = experiment?.options.find(({ id }) => id === optionId);
      if (!experiment || !option) throw new WorkflowError(400, 'Choose an available experiment and change.');
      const time = now();
      tokens = Math.min(24, tokens + Math.max(0, time - last) / 1000);
      last = time;
      if (tokens < 1 || inFlight >= 2) throw new WorkflowError(429, 'The playground is busy. Try again in a moment.');
      tokens -= 1;
      inFlight += 1;
      try {
        const [original, modified] = await Promise.all([evaluate(experiment.original), evaluate(option.sources)]);
        return { original, modified, ...(option.expectation ? { expectation: option.expectation } : {}) };
      } finally { inFlight -= 1; }
    },
  };
}
