import { taskKinds } from './contracts.ts';
import type { IssueCategory, ReasonCode, TaskKind } from './contracts.ts';

const month = 'January|February|March|April|May|June|July|August|September|October|November|December';
export const dateSource = `(?:\\d{4}-\\d{2}-\\d{2}|(?:${month}) \\d{1,2}, \\d{4})`;
const datePattern = new RegExp(`\\b${dateSource}\\b`, 'gi');
const phonePattern = /(?:\b\d{3}-\d{3}-\d{4}\b|\(\d{3}\) \d{3}-\d{4}\b)/g;
export const clinicalContent = /\b(?:medications?|dos(?:e|es|age)|insulin|opioids?|tablets?|injections?|prescriptions?|symptoms?|diagnos\w*|treatments?|emergenc\w*|wound|therapy|surgery|antibiotics?|blood pressure|oxygen settings|resume taking|stop taking|mg|mL)\b/i;
const paperwork = /\b(?:forms?|paperwork|documents?|summar(?:y|ies)|letters?|records?|instructions|receipts?|vouchers?|permits?|packets?)\b/i;
const equipment = /\b(?:equipment|walker|wheelchair|commode|crutches|loaner|mobility aid)\b/i;
const modifierPattern = /^(?:(?:on|by|at|in|within|from)\s+.+|on)$/i;
const qualifiers = /\b(?:when available|may|could|tentative|or|confirm whether|as needed|to be confirmed)\b/i;
const compound = /;|:(?![0-5]\d\b)|\band\s+(?:attend|schedule|print|submit|email|return|send|bring|take|use|start|stop|call|pick up|collect)\b/i;
const conditionSuffix = /\s+(?<condition>(?:only if|if|unless|provided that|after)\s+.+)$/i;
const conditionLead = /^(?:only if|if|unless|provided that|after)\s+/i;
const directiveLead = /^(?:please\s*,?\s+)?(?:(?:(?:the\s+)?(?:family\s+)?(?:caregiver|coordinator|patient)|you)\s+(?:should|must|needs? to)\s+(?:please\s+)?)?/i;
const emailVerb = /^e-?mail\b/i;
const actionVerb = /^(?:attend|go to|schedule|book|arrange|print|bring|take along|submit|return|send|e-?mail|call|pick up|collect)\b/i;
export const placeholder = /^(?:tbd|tba|n\/?a|unknown|pending|not (?:listed|specified|set)|to (?:be (?:determined|confirmed)|follow)|[-_?]+)$/i;

const grammar: Record<TaskKind, RegExp> = {
  attend: /^(?:attend|go to) (?:your |the )?(?<target>[\p{L}\w '&-]+? (?:follow[ -]up|appointment))(?<tail>(?: (?:on|at|by|in|within)\b.*)?)[.!]?$/diu,
  schedule: /^(?:schedule|book|arrange) (?:your |the |an? )?(?<target>[\p{L}\w '&-]+? (?:follow[ -]up|appointment))(?<tail>(?: (?:on|at|by|in|within)\b.*)?)[.!]?$/diu,
  print: /^print (?:(?:a copy of|out) )?(?<target>[\p{L}\w '&-]+?)(?: for your records)?[.!]?$/diu,
  bring: /^(?:bring|take along) (?:a copy of )?(?<target>[\p{L}\w '&-]+?)(?: to (?<location>[\p{L}\w '&-]+))?[.!]?$/diu,
  submit: /^(?:submit|return|send|e-?mail) (?:a copy of )?(?<target>[\p{L}\w '&-]+?)(?: to (?<location>[\p{L}\w '&-]+|[\w.+-]+@[\w.-]+\.[a-z]{2,}))?[.!]?$/diu,
  call_equipment: /^call (?:the )?(?<target>[\p{L}\w '&-]+?) (?:(?:at (?<contact>.+?)|using the (?:phone )?number in the contact box) )?to (?:arrange|schedule|confirm) (?<purpose>pickup|delivery)[.!]?$/diu,
  pick_up: /^(?:pick up|collect) (?:your |the )?(?<target>[\p{L}\w '&-]+?)(?<tail>(?: (?:from|at|on)\b.*)?)[.!]?$/diu,
};

export interface LocalIssue {
  type: 'ambiguity' | 'missing_detail';
  code: ReasonCode;
  category: IssueCategory;
  message: string;
}

export function surfaceFields(text: string) {
  return {
    date: [...text.matchAll(datePattern)][0]?.[0] ?? null,
    phone: [...text.matchAll(phonePattern)][0]?.[0] ?? null,
  };
}

export function calendarDate(value: string | null): string | null {
  if (!value) return null;
  const parsed = new Date(`${value} UTC`);
  if (!Number.isFinite(parsed.valueOf())) return null;
  const normalized = parsed.toISOString().slice(0, 10);
  if (/^\d{4}-/.test(value)) return normalized === value ? normalized : null;
  const formatted = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(parsed);
  return formatted.toLowerCase() === value.toLowerCase() ? normalized : null;
}

export function normalizeEntity(value: string | null): string {
  return (value ?? '').toLowerCase().trim().replace(/^(?:the|your|an?)\s+/, '').replace(/\s+/g, ' ');
}

export function normalizePhone(value: string | null): string | null {
  return value?.replace(/\D/g, '') ?? null;
}

function parseModifiers(raw: string) {
  let remainder = raw.trim().replace(/[.!]$/, '');
  let date: string | null = null;
  let dateRelation: string | null = null;
  let location: string | null = null;
  let time: string | null = null;
  const dateClause = new RegExp(`(?:^|\\s)(on|by) (${dateSource})(?=$|\\s)`, 'i').exec(remainder);
  if (dateClause) {
    date = dateClause[2] ?? null;
    dateRelation = dateClause[1]?.toLowerCase() ?? null;
    remainder = `${remainder.slice(0, dateClause.index)} ${remainder.slice(dateClause.index + dateClause[0].length)}`.trim();
  }
  const clock = /(?:^|\s)at (?:(?<hour>0?[1-9]|1[0-2])(?::(?<minute>[0-5]\d))?\s*(?<period>[ap])\.?m\.?|(?<clock>(?:[01]\d|2[0-3]):[0-5]\d)|(?<named>noon|midnight))(?=$|\s)/i.exec(remainder);
  if (clock?.groups) {
    const { hour, minute, period, named, clock: international } = clock.groups;
    time = international ?? (named ? (named.toLowerCase() === 'noon' ? '12:00' : '00:00')
      : `${String((Number(hour) % 12) + (period?.toLowerCase() === 'p' ? 12 : 0)).padStart(2, '0')}:${minute ?? '00'}`);
    remainder = `${remainder.slice(0, clock.index)} ${remainder.slice(clock.index + clock[0].length)}`.trim();
  }
  const place = /^(?:at|from) ([\p{L}\w '&-]+)$/u.exec(remainder)?.[1];
  if (place && !placeholder.test(place) && !/^(?:\d|noon\b|midnight\b)/i.test(place) && !/\b(?:on|by|within|unless|or)\b/i.test(place)) {
    location = place;
    remainder = '';
  }
  const unclearLocation = /^(?:at|from)\s+/.test(remainder.toLowerCase());
  return { date, dateRelation, location, time, unclearLocation, unresolved: Boolean(!unclearLocation && remainder && modifierPattern.test(remainder)) };
}

function leadingCondition(text: string) {
  if (!conditionLead.test(text)) return;
  for (const delimiter of text.matchAll(/,\s+/g)) {
    const end = delimiter.index + delimiter[0].length;
    const remaining = text.slice(end);
    const lead = directiveLead.exec(remaining)?.[0].length ?? 0;
    if (actionVerb.test(remaining.slice(lead))) return { end, condition: text.slice(0, delimiter.index) };
  }
}

function instructionParts(raw: string) {
  const boundary = /^\s*(?:(?:[-•–—]|\d+[.)])\s+)?(?:Visit (?<visit>[A-Z0-9]+(?:-[A-Z0-9]+)*)\.\s*)?/i.exec(raw)!;
  const text = raw.slice(boundary[0].length).trimEnd();
  const prefix = leadingCondition(text);
  const afterCondition = text.slice(prefix?.end ?? 0);
  const lead = directiveLead.exec(afterCondition)?.[0].length ?? 0;
  const remainder = afterCondition.slice(lead);
  const suffix = conditionSuffix.exec(remainder);
  const action = (suffix ? remainder.slice(0, suffix.index) : remainder).replace(/[.!]$/, '').trimEnd();
  const conditions = [prefix?.condition, suffix?.groups?.condition].filter((value): value is string => Boolean(value));
  return { text, action, conditions, actionStart: boundary[0].length + (prefix?.end ?? 0) + lead, visitId: boundary.groups?.visit?.toUpperCase() ?? null };
}

export function normalizedCandidateText(raw: string) {
  const { action } = instructionParts(raw);
  return action.replace(/^take along\b/i, 'bring').replace(/^print out\b/i, 'print')
    .replace(/^go to\b/i, 'attend').replace(/^e-?mail\b/i, 'submit');
}

export function interpretInstruction(kind: TaskKind, raw: string) {
  const { text, action, conditions, actionStart, visitId } = instructionParts(raw);
  if (clinicalContent.test(action) || compound.test(action)) return;

  const match = grammar[kind].exec(action);
  const target = match?.groups?.target;
  const targetEnd = match?.indices?.groups?.target?.[1];
  if (!target || targetEnd === undefined) return;
  if ((kind === 'print' || kind === 'bring' || kind === 'submit') && !paperwork.test(target)) return;
  if ((kind === 'call_equipment' || kind === 'pick_up') && !equipment.test(target)) return;

  const tail = match.groups?.tail ?? '';
  const { date, dateRelation, location, time, unclearLocation, unresolved } = parseModifiers(tail);
  const contact = match.groups?.contact?.trim();
  const phone = contact ? surfaceFields(contact).phone : null;
  const contactUnclear = Boolean(contact && phone !== contact);
  const email = kind === 'submit' && emailVerb.test(action);
  return {
    kind, text, target, date, dateRelation, phone, contactUnclear, time,
    location: location ?? (match.groups?.location && !placeholder.test(match.groups.location) ? match.groups.location : null),
    purpose: email ? 'email' : match.groups?.purpose?.toLowerCase() ?? null,
    visitId,
    conditions,
    unclearDate: unresolved || Boolean(date && !calendarDate(date)),
    unclearLocation: unclearLocation || Boolean(match.groups?.location && placeholder.test(match.groups.location)) || (email && !match.groups?.location),
    uncertain: qualifiers.test(unresolved && tail ? action.slice(0, -tail.length) + tail.replace(/\bor\b/gi, '') : action),
    actionStart, targetEnd: actionStart + targetEnd,
  };
}

export type Instruction = NonNullable<ReturnType<typeof interpretInstruction>>;

export function recognizeInstruction(line: string): Instruction | undefined {
  for (const kind of taskKinds) {
    const instruction = interpretInstruction(kind, line);
    if (instruction) return instruction;
  }
}
