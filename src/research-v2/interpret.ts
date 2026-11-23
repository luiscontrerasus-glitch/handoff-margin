import type { Evidence, SourceDocument, TaskKind } from '../contracts.ts';
import { citeLine } from '../documents.ts';
import { calendarDate, clinicalContent, dateSource, normalizeEntity, surfaceFields } from '../logistics.ts';

export const materialFields = ['date', 'time', 'phone', 'location'] as const;
export type MaterialField = typeof materialFields[number];
export type Facts = Record<MaterialField, string | null>;
export const emptyFacts = (): Facts => ({ date: null, time: null, phone: null, location: null });
const object = '[\\p{L}\\p{N} &’\'-]+?';
const paperwork = /\b(?:forms?|paperwork|documents?|summar(?:y|ies)|letters?|records?|instructions?|receipts?|vouchers?|permits?|packets?|passes|pass|slips?|badges?|folders?|sheets?|stubs?|affidavits?|authorizations?|acknowledg[e]?ments?|tall(?:y|ies)|clearances?|dockets?|copies|copy|inventory|envelopes?|notices?|certificates?|checklists?|tickets?|sleeves?|access cards?)\b/i;
const equipment = /\b(?:equipment|walkers?|wheelchairs?|commodes?|crutches|loaners?|loans?|loaner trays?|mobility aids?|carts?|monitors?|rentals?|trays?|stockroom|transfer boards?|reacher|ramps?|stands?|slings?|cushions?|grabbers?)\b/i;
const safeTarget = /^[\p{L}\p{N} &'’/()-]+$/u;
const generic = /^(?:(?:it|that|them|this|the same|item|items|follow[ -]up|appointment|equipment|paperwork|form))$/i;
const history = /^(?:archive[ds]? (?:activities|instructions?|records?)|historical(?: [a-z]+)*|previous (?:visits?|shift|instructions?)|past visits?|staff examples?)\b/i;
const current = /^(?:current(?: [a-z]+)*|next (?:actions|steps)|active logistics|household actions)\s*:?[.!]?$/i;
const leadingCondition = /^(?:only if|if|unless|once|when|after|provided(?: that)?|as long as)\s+/i;
const safetyQualifier = /\b(?:when available|only after|if possible|pending|as needed|unless|provided that|to be confirmed|tentative|or)\b/i;
const visit = /^(?:visit|booking|reference)\s+(?<id>[A-Z0-9]+(?:-[A-Z0-9]+)*)\s*(?:[.:]\s*|$)/i;

const patterns: Array<{ kind: TaskKind; action: RegExp; discovery?: 'model'; domain?: RegExp }> = [
  { kind: 'attend', action: /^(?:attend|go to|show up for) (?<target>.+)$/i },
  { kind: 'attend', action: /^(?:check in for|make your way to) (?<target>.+)$/i, discovery: 'model' },
  { kind: 'schedule', action: /^(?:schedule|book|arrange|set up) (?<target>.+)$/i },
  { kind: 'schedule', action: /^(?:put|place) (?<target>.+?) on (?:the|your) calendar$/i, discovery: 'model' },
  { kind: 'print', action: /^(?:print(?: out)?|make (?:a paper|a hard) copy of) (?<target>.+?)(?: for your records)?$/i, domain: paperwork },
  { kind: 'print', action: /^(?:get|produce) (?:a hard|a paper) copy of (?<target>.+)$/i, domain: paperwork, discovery: 'model' },
  { kind: 'bring', action: /^(?:bring|take along|carry|take) (?<target>.+?)(?: with you)?$/i, domain: paperwork },
  { kind: 'bring', action: /^(?:put|pack) (?<target>.+?) (?:in|into) (?:your|the) (?:bag|folder|visit packet)$/i, domain: paperwork },
  { kind: 'submit', action: /^(?:submit|return|send|e-?mail|deliver|hand in|hand over) (?<target>.+)$/i, domain: paperwork },
  { kind: 'submit', action: /^(?:forward|transmit) (?<target>.+?) by (?:e-?mail)(?<tail> to .+)?$/i, domain: paperwork, discovery: 'model' },
  { kind: 'submit', action: /^(?:put|place|drop) (?<target>.+?) (?:in|into) (?<tail>.+ inbox)$/i, domain: paperwork, discovery: 'model' },
  { kind: 'pick_up', action: /^(?:pick up|collect|retrieve) (?<target>.+)$/i, domain: equipment },
  { kind: 'call_equipment', action: /^(?:call|phone|ring|telephone) (?<target>.+)$/i, domain: equipment },
  { kind: 'call_equipment', action: /^(?:dial|contact) (?<target>.+)$/i, domain: equipment, discovery: 'model' },
];

const tidy = (text: string) => text.trim().replace(/[.!]$/, '').trim();
const entity = (text: string) => tidy(text).replace(/^(?:your|a|an|the)\s+/i, '');
const actionCue = /^(?:(?:(?:the )?(?:family )?(?:caregiver|coordinator)|you) (?:should|must|need(?:s)? to) )?(?:please[, ]+)?(?:attend|go to|show up|check in|make your way|schedule|book|arrange|set up|put|place|print|make|produce|get|bring|take|carry|pack|submit|return|send|e-?mail|deliver|hand|forward|transmit|drop|pick up|collect|retrieve|call|phone|ring|telephone|dial|contact)\b/i;
const noAction = /^(?:do not|don't|avoid |no need|never |if you wish|optional\b|example\b)|(?:\b(?:was|were|already) (?:completed|collected|printed|cancelled|canceled)|\bis optional)\b/i;
const dateTimeQualifier = /\b(?:at about|around|approximately|no earlier than|no later than|between|not before|not after|before|by|until|within|after)\b/i;
const beforeBody = /^\s*(?:(?:\d+|[ivxlcdm]{1,5})[.)]|[a-z]\s*[›>]|[-•*–—])\s+|^\s*\d{1,2}\s{1,}(?=[A-Za-z])/i;
const directive = /^(?:please[, ]+)?(?:(?:the )?(?:family )?(?:caregiver|coordinator)|you) (?:should|must|need(?:s)? to) (?:please[, ]+)?|^please[, ]+/i;
const dateMatch = new RegExp(`\\b${dateSource}\\b`, 'gi');

export function clock(text: string) {
  const exact = /^(?:(?<clock>(?:[01]\d|2[0-3]):[0-5]\d)|(?<hour>0?[1-9]|1[0-2])(?::(?<minute>[0-5]\d))?\s*(?<period>[ap])\.?m\.?|(?<named>noon|midnight))$/i.exec(tidy(text))?.groups;
  if (!exact) return null;
  if (exact.clock) return exact.clock;
  if (exact.named) return exact.named.toLowerCase() === 'noon' ? '12:00' : '00:00';
  return `${String(Number(exact.hour) % 12 + (exact.period?.toLowerCase() === 'p' ? 12 : 0)).padStart(2, '0')}:${exact.minute ?? '00'}`;
}

export function parseField(field: MaterialField, raw: string) {
  const text = tidy(raw);
  if (field === 'time') return clock(text);
  if (field === 'date') return calendarDate(text);
  if (field === 'phone') return surfaceFields(text).phone === text ? text : null;
  if (/^(?:tbd|tba|unknown|pending|none|not |to be|unassigned|n\/a)/i.test(text)) return null;
  return (safeTarget.test(text) || /^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(text)) && !generic.test(text) ? text : null;
}

export const fieldLabel = /^(?:(?:visit|booking|reference)\s+[A-Z0-9]+(?:-[A-Z0-9]+)*\s*[.: -]+)?(?<key>date|visit date|appointment date|day|time|start time|arrival time|appointment time|location|site|venue|desk|pickup point|destination|recipient|phone|telephone|contact|callback number|published phone)\s*(?::|=|\s[-–—]\s)\s*(?<value>.*)$/i;
export function fieldName(value: string): MaterialField {
  if (/time/i.test(value)) return 'time';
  if (/date|^day$/i.test(value)) return 'date';
  if (/phone|contact|callback/i.test(value)) return 'phone';
  return 'location';
}

export type ActionProof = {
  kind: TaskKind; target: string; visitId: string | null; facts: Facts; required: MaterialField[]; unclear: MaterialField[];
  conditions: string[]; discovery: 'rules' | 'model'; anchor: Evidence; actionEvidence: Evidence[]; original: string;
};

function interpret(body: string, anchor: Evidence, actionEvidence: Evidence[], inheritedVisit: string | null, precondition?: string): ActionProof[] {
  let clean = tidy(body.replace(beforeBody, ''));
  const id = visit.exec(clean);
  const visitId = id?.groups?.id?.toUpperCase() ?? inheritedVisit;
  clean = clean.slice(id?.[0].length ?? 0).trim();
  if (!clean || clean.includes('?') || clinicalContent.test(clean) || noAction.test(clean)) return [];
  const conditions = precondition ? [precondition] : [];
  if (leadingCondition.test(clean)) {
    const separator = [...clean.matchAll(/[,;]\s+/g)].find((match) => actionCue.test(clean.slice(match.index + match[0].length)));
    if (!separator) return [];
    conditions.push(clean.slice(0, separator.index));
    clean = clean.slice(separator.index + separator[0].length);
  }
  clean = clean.replace(directive, '');
  const suffix = /\s+(?<condition>(?:only if|if|unless|provided that|once|after)\s+.+)$/i.exec(clean);
  if (suffix?.groups?.condition) { conditions.push(suffix.groups.condition); clean = tidy(clean.slice(0, suffix.index)); }
  if (safetyQualifier.test(clean)) conditions.push(clean);

  const compound = /^print (?<object>.+?) and bring (?:it|the (?:copy|printout)) to (?<destination>.+)$/i.exec(clean)?.groups;
  if (compound?.object && compound.destination && paperwork.test(compound.object)) {
    return [`Print ${compound.object}`, `Bring ${compound.object} to ${compound.destination}`].flatMap((clause) =>
      interpret(clause, anchor, actionEvidence, visitId, conditions.join(' · ') || undefined));
  }
  // Keep unknown compounds out of the actionable queue.
  if (/;|\band\s+(?:bring|send|submit|print|call|collect|return|attend|schedule|book|pick up)\b/i.test(clean)) return [];

  for (const pattern of patterns) {
    const match = pattern.action.exec(clean)?.groups;
    if (!match?.target) continue;
    const original = match.target;
    let target = original;
    let modifiers = match.tail?.trim() ?? '';
    const facts = emptyFacts();
    const required: MaterialField[] = [];
    const unclear: MaterialField[] = [];
    const kind = pattern.kind;

    if (kind === 'attend' || kind === 'schedule') {
      target = original.replace(/^(?:an? |the )?(follow[ -]up|appointment) (?:with|at) (.+)$/i, '$2 $1');
      const named = new RegExp(`^(?<name>${object} (?:follow[ -]up|appointment))(?<rest>\\s.*)?$`, 'iu').exec(entity(target))?.groups;
      if (!named?.name || /^that (?:follow[ -]up|appointment)$/i.test(named.name)) continue;
      target = named.name;
      modifiers = named.rest?.trim() ?? '';
    } else if (kind === 'call_equipment') {
      const split = /\s+(?:at\s+(?=[\d(])|on\s+(?=[\d(])|using\s+|to\s+(?:arrange|confirm|schedule)\b)/i.exec(original);
      if (split) { target = original.slice(0, split.index); modifiers = original.slice(split.index).trim(); }
      if (/^\d/.test(target) || !equipment.test(target)) continue;
    } else {
      target = target.replace(/^a copy of /i, '');
      const split = /\s+(?:to|at|from|on|by|before|after)\s+/i.exec(target);
      if (split) { modifiers = target.slice(split.index).trim(); target = target.slice(0, split.index); }
    }
    target = entity(target);
    if (generic.test(target) && kind !== 'pick_up' || !safeTarget.test(target) || (pattern.domain && !pattern.domain.test(target))) continue;

    const dates = [...modifiers.matchAll(dateMatch)].map((found) => found[0]);
    const times = [...modifiers.matchAll(/\bat\s+((?:[01]\d|2[0-3]):[0-5]\d|(?:0?[1-9]|1[0-2])(?::[0-5]\d)?\s*[ap]\.?m\.?|noon|midnight)(?=\s|$|[,;])/gi)].map((found) => found[1]!);
    if (dates.length) { required.push('date'); facts.date = dates.length === 1 ? calendarDate(dates[0]!) : null; if (!facts.date) unclear.push('date'); }
    if (times.length) { required.push('time'); facts.time = times.length === 1 ? clock(times[0]!) : null; if (!facts.time) unclear.push('time'); }
    if (dateTimeQualifier.test(modifiers) || /\b(?:tomorrow|tonight|next week|today|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i.test(modifiers)) {
      unclear.push(facts.time || /\b(?:time|noon|midnight)\b/i.test(modifiers) ? 'time' : 'date');
    }
    let remaining = modifiers;
    for (const value of dates) remaining = remaining.replace(new RegExp(`(?:on|by)\\s+${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i'), '').trim();
    for (const value of times) remaining = remaining.replace(`at ${value}`, '').trim();
    if (kind === 'call_equipment' || kind === 'schedule') {
      facts.phone = surfaceFields(modifiers).phone;
      if (kind === 'call_equipment' || /\b(?:call|phone|contact|using)\b/i.test(modifiers)) required.push('phone');
    }
    const destination = /^(?:to|at|from|in|into)\s+(.+)$/i.exec(remaining)?.[1] ?? (/inbox$/i.test(remaining) ? remaining : null);
    if (destination && kind !== 'call_equipment' && !dates.includes(destination) && !clock(destination)) {
      if (/^(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|opening|closing|lunchtime)\b/i.test(destination)) unclear.push('time');
      else { required.push('location'); facts.location = parseField('location', destination); }
    }
    if (kind === 'attend') required.push('date');
    if (kind === 'pick_up' || (kind === 'submit' && /\b(?:e-?mail|forward|transmit|deliver|inbox)\b/i.test(clean))) required.push('location');
    if (modifiers && !destination && !dates.length && !times.length && kind !== 'call_equipment' && !isBenignPurpose(modifiers)) {
      // A lexical timing/location cue with an unresolved value is material.
      if (/^(?:on|by|within)\b/i.test(modifiers)) unclear.push('date');
      else if (/^(?:at|from|to)\b/i.test(modifiers)) unclear.push('location');
    }
    return [{ kind, target, visitId, facts, required: [...new Set(required)], unclear: [...new Set(unclear)], conditions,
      discovery: pattern.discovery ?? 'rules', anchor, actionEvidence, original: actionEvidence.map(({ quote }) => quote.trim()).join(' ') }];
  }
  return [];
}

function isBenignPurpose(modifier: string) { return /^(?:to confirm|to arrange|for your records)\b/i.test(modifier); }

export function readProhibition(row: { text: string; evidence: Evidence }) {
  const source = row.text.replace(beforeBody, '').replace(/^please[, ]+/i, '');
  const id = visit.exec(source);
  const negative = /^(?:do not|don't|never) (.+)$/i.exec(source.slice(id?.[0].length ?? 0).trim())?.[1];
  return negative ? interpret(negative, row.evidence, [row.evidence], id?.groups?.id?.toUpperCase() ?? null) : [];
}

export function readActivity(document: SourceDocument) {
  const rows = document.lines.filter(({ text }) => text.trim()).map((line) => ({ line, evidence: citeLine(document, line), text: line.text.trim() }));
  const proofs: ActionProof[] = [];
  const retired = new Set<string>();
  let archived = false;
  for (const [index, row] of rows.entries()) {
    if (current.test(row.text)) archived = false;
    if (history.test(row.text)) archived = true;
    if (archived) { retired.add(`${row.line.page}:${row.line.line}`); continue; }
    const previous = rows[index - 1];
    const next = rows[index + 1];
    const nearby = (other: typeof row | undefined) => other?.line.page === row.line.page && Math.abs(other.line.line - row.line.line) <= (document.format === 'pdf' ? 2 : 1);
    const headerId = nearby(previous) && previous ? visit.exec(previous.text) : null;
    const inheritedVisit = headerId?.[0] === previous?.text ? headerId?.groups?.id?.toUpperCase() ?? null : null;
    const headerCondition = nearby(previous) && previous && leadingCondition.test(previous.text) && /:\s*$/.test(previous.text) ? previous : null;
    const evidence = headerCondition ? [row.evidence, headerCondition.evidence] : [row.evidence];
    let parsed = interpret(row.line.text, row.evidence, evidence, inheritedVisit, headerCondition?.text.replace(/:$/, ''));
    const namedVisit = previous && nearby(previous) ? /^The (.+? (?:follow[ -]up|appointment)) is on (.+?)[.!]?$/i.exec(previous.text) : null;
    const anaphoric = /^(?:please )?check in for (?:that|the) (?:follow[ -]up|appointment) at (.+)$/i.exec(row.text);
    if (!parsed.length && namedVisit?.[1] && namedVisit[2] && anaphoric?.[1] && previous && calendarDate(tidy(namedVisit[2]))) {
      parsed = interpret(`Attend ${namedVisit[1]} on ${tidy(namedVisit[2])} at ${anaphoric[1]}`, row.evidence, [...evidence, previous.evidence], inheritedVisit);
    }
    if (!parsed.length && nearby(next) && next && !/[.!?:;]$/.test(row.text) && !fieldLabel.test(row.text) && /^[a-z]/.test(next.text)
      && !actionCue.test(next.text) && !fieldLabel.test(next.text)) {
      parsed = interpret(`${row.text} ${next.text}`, row.evidence, [...evidence, next.evidence], inheritedVisit, headerCondition?.text.replace(/:$/, ''));
    }
    proofs.push(...parsed);
  }
  return { rows, proofs, retired };
}
