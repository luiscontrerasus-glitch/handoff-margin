import type { Evidence, SourceDocument } from '../contracts.ts';
import { citeLine } from '../documents.ts';
import { calendarDate, clinicalContent, dateSource, normalizeEntity, surfaceFields } from '../logistics.ts';
import { clock, fieldLabel, fieldName, parseField, readActivity } from '../research-v2/interpret.ts';
import type { MaterialField } from '../research-v2/interpret.ts';

export type ContextLine = { text: string; evidence: Evidence; refs: string[]; rawRefs: string[]; scopeEvidence: Evidence[] };
export type ScopedField = { field: MaterialField; value: string | null; source: ContextLine; owner?: string };
export type Cancellation = { source: ContextLine; name: string | null; dates: string[]; monthDays: string[]; time: string | null; definite: boolean };
export type Revision = { source: ContextLine; field: MaterialField; value: string | null; oldValue: string | null; owner: string | null; definite: boolean };
export type Prerequisite = { source: ContextLine; key: string; state: 'required' | 'pending' | 'satisfied' };

const identifier = '[A-Z0-9]+(?:-[A-Z0-9]+)*';
const referenceType = '(?:visit|booking|reservation|order|request|ticket|reference|ref|case|record|clearance record|work order)';
const reference = new RegExp(`\\b${referenceType}(?:\\s+(?:id|number|no\\.))?\\s*[:#/]?\\s+(${identifier})\\b`, 'gi');
const scopeHeader = new RegExp(`^${referenceType}(?:\\s+(?:id|number|no\\.))?\\s*[:#/]?\\s+${identifier}(?=\\s|[.:]|$)`, 'i');
const actionCue = /^(?:(?:[-*•]|\d+[.)]|[ivxlcdm]{1,5}[.)])\s+)?(?:please\s+)?(?:attend|go to|check in|print|bring|carry|submit|return|send|email|hand in|deliver|call|ring|phone|schedule|book|arrange|collect|retrieve|pick up)\b/i;
const archiveHeader = /^(?:archived?|history|historical|earlier draft|prior instructions?|previous (?:shift|visits?))(?:\s+[a-z ]{1,35})?\s*[:/—-]?$/i;
const activeHeader = /^(?:current|active|final|live|household)(?:\s+(?:instructions?|actions?|logistics|copy|notes?|errands?))\s*[:/—-]?$/i;
const placeholder = /^(?:awaiting\b|pending\b|(?:allocation|assignment|confirmation|details?)\s+(?:pending|outstanding)\b|unallocat\w*\b|unassign\w*\b|unknown\b|missing\b|not (?:yet |currently )?(?:assigned|confirmed|listed|available|supplied|set|specified)\b|to be (?:assigned|confirmed|filled|decided|set|provided)\b|no (?:assignment|location|destination|contact|number|date|time)\b|will (?:be (?:set|announced|posted|assigned|confirmed)|follow)\b|see (?:the )?(?:attached|attachment|invitation|portal)\b|tba\b|tbd\b|n\/?a\b|open slot\b|[?—–-]+$)/i;
const fieldWords = 'appointment date|visit date|scheduled date|date|day|reporting time|check-in time|scheduled time|arrival time|slot time|start time|time|pickup location|pick-up location|pickup point|collection point|handoff location|drop-off point|delivery destination|destination|recipient|venue|location|site|contact number|callback number|contact phone|published phone|telephone|phone';
const typedField = new RegExp(`^(?<label>${fieldWords})\\s*(?::|=|\\s[-–—]\\s)\\s*(?<value>.*)$`, 'i');
const datePattern = new RegExp(`\\b${dateSource}\\b`, 'gi');
const cancellationWords = /\b(?:cancel(?:led|ed)|called off|called-off|withdrawn|will not (?:take place|go ahead|proceed)|is off)\b/i;
const uncertain = /\b(?:tentative(?:ly)?|might|may|could|possibly|pending|if|unless|proposed)\b/i;
const changeMarker = /\b(?:correction|amendment|replacement|supersedes|replaces|revised|corrected|reroute|updated|change notice)\b/i;

export const evidenceKey = (item: Evidence) => `${item.digest}:${item.page}:${item.line}:${item.start}:${item.end}`;
export const lineKey = (item: Evidence) => `${item.digest}:${item.page}:${item.line}`;
export function distinctEvidence(evidence: Evidence[]) {
  return [...new Map(evidence.map((item) => [evidenceKey(item), item])).values()];
}

export const canonicalName = (name: string) => normalizeEntity(name).replace(/[.!?:]$/, '').replace(/\s+/g, ' ').trim();
const tidy = (value: string) => value.trim().replace(/[.!]$/, '').trim();

export function references(text: string) {
  return [...new Set([...text.matchAll(reference)].map((match) => match[1]!.toUpperCase()).filter((key) => /\d/.test(key)))];
}

function stripReference(text: string) {
  const match = scopeHeader.exec(text);
  if (!match || !references(match[0]).length) return text;
  return text.slice(match[0].length).replace(/^\s*[.:]\s*/, '').trim();
}

export function isUnspecified(value: string | null) {
  return value === null || !value.trim() || placeholder.test(tidy(value));
}

export function materialValue(field: MaterialField, raw: string) {
  if (isUnspecified(raw)) return null;
  if (field === 'phone') {
    const source = tidy(raw);
    return surfaceFields(source).phone === source ? source : null;
  }
  return parseField(field, raw);
}

export function parseClock(raw: string) {
  const snippets = raw.match(/\b(?:[01]\d|2[0-3]):[0-5]\d\b|\b(?:0?[1-9]|1[0-2])(?::[0-5]\d)?\s*[ap]\.?m\.?|\b(?:noon|midnight)\b/gi) ?? [];
  return snippets.length === 1 ? clock(snippets[0]!) : null;
}

export function collectContext(documents: SourceDocument[]) {
  const rows: ContextLine[] = [];
  for (const document of documents) {
    const oldActivity = readActivity(document);
    let heldSection = false;
    let scope: { refs: string[]; page: number; last: number; oneAction: boolean; anchor: Evidence } | null = null;
    for (const source of document.lines) {
      const { page, line } = source;
      const text = source.text.trim();
      if (!text) { if (document.format === 'text') scope = null; continue; }
      if (activeHeader.test(text)) { heldSection = false; scope = null; continue; }
      if (archiveHeader.test(text)) { heldSection = true; scope = null; continue; }
      if (heldSection || oldActivity.retired.has(`${page}:${line}`) || clinicalContent.test(text)) continue;
      const rawRefs = references(text);
      const body = stripReference(text);
      if (scope && (scope.page !== page || line - scope.last > (document.format === 'pdf' ? 2 : 1))) scope = null;
      const standalone = /^[\p{L} /-]{2,48}\s+[:#/]?\s*[A-Z0-9]+(?:-[A-Z0-9]+)*[.:]?$/iu.test(text) && !actionCue.test(text);
      const heading = rawRefs.length > 0 && (standalone || (scopeHeader.test(text)
        && (!body || /^(?:applies to|for the following|related instructions|details follow|instructions follow)\b/i.test(body))));
      const evidence = citeLine(document, source);
      if (heading) scope = { refs: rawRefs, page, last: line, oneAction: /following|applies to/i.test(body), anchor: evidence };
      const refs = rawRefs.length ? rawRefs : scope?.refs ?? [];
      rows.push({ text, evidence, refs, rawRefs, scopeEvidence: scope && !rawRefs.length ? [scope.anchor] : [] });
      if (scope) {
        if (rawRefs.length && !heading && rawRefs.some((id) => !scope?.refs.includes(id))) scope = null;
        else if (scope.oneAction && actionCue.test(body)) scope = null;
        else scope.last = line;
      }
    }
  }
  return rows;
}

function asField(label: string): MaterialField {
  return /time/i.test(label) ? 'time' : /date|^day$/i.test(label) ? 'date' : /phone|telephone|number/i.test(label) ? 'phone' : 'location';
}

export function fieldStatement(row: ContextLine): ScopedField | undefined {
  const body = stripReference(row.text);
  if (changeMarker.test(body)) return;
  const typed = typedField.exec(body)?.groups;
  if (typed?.label) {
    const field = asField(typed.label);
    return { field, value: materialValue(field, typed.value ?? ''), source: row };
  }
  const legacy = fieldLabel.exec(body)?.groups;
  if (legacy?.key) {
    const field = fieldName(legacy.key);
    return { field, value: materialValue(field, legacy.value ?? ''), source: row };
  }
  const named = new RegExp(`^(?<owner>[\\p{L}\\p{N} &'’/-]+?)\\s+(?<label>${fieldWords})\\s*[:=]\\s*(?<value>.+)$`, 'iu').exec(body)?.groups;
  if (!named?.owner || !named.label) return;
  const field = asField(named.label);
  return { field, value: materialValue(field, named.value ?? ''), source: row, owner: canonicalName(named.owner) };
}

export function cancellationStatement(source: ContextLine): Cancellation | undefined {
  const raw = stripReference(source.text).replace(/^(?:a|the)\s+(?:(?:desk|clinic|staff|scheduling)\s+)?(?:notice|message|update|bulletin|note)\s+(?:says|states|reports|advises)(?:\s+that)?\s+/i, '');
  if ((!cancellationWords.test(raw) && !/^(?:proposed\s+)?cancellation\s*:/i.test(raw))
    || /\b(?:not (?:cancel(?:led|ed)|withdrawn)|no cancellation|cancel(?:lation)? fee)\b/i.test(raw)
    || /^(?:please\s+)?(?:print|bring|submit|return|send|email|collect)\b/i.test(raw)) return;
  const name = /(?:^|:\s+)(?:the\s+|your\s+)?(?<name>[\p{L}\p{N} &'’/-]{2,55}\b(?:appointment|follow[ -]up|booking|visit))(?=\s+(?:on|at|has|is|was|will|might|may|could)\b)/iu.exec(raw)?.groups?.name;
  const abstract = /^(?:the|this|that|your|original|current|upcoming|scheduled|tomorrow's|today's|[a-z]+day's)\s*$/i;
  const usable = name && !abstract.test(name.replace(/\b(?:appointment|follow[ -]up|booking|visit)\s*$/i, '').trim()) ? canonicalName(name) : null;
  const dates = [...raw.matchAll(datePattern)].flatMap(([text]) => calendarDate(text) ?? []);
  const monthDays = dates.length ? [] : [...raw.matchAll(/\b(January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2})\b/gi)]
    .flatMap((match) => calendarDate(`${match[1]} ${Number(match[2])}, 2000`)?.slice(5) ?? []);
  return { source, name: usable, dates, monthDays, time: parseClock(raw), definite: cancellationWords.test(raw) && !uncertain.test(raw) };
}

export function revisionStatement(source: ContextLine): Revision | undefined {
  const raw = stripReference(source.text);
  if (!changeMarker.test(raw)) return;
  const remainder = raw.replace(/^(?:correction|amendment|replacement|revised|corrected|updated|reroute|change notice)\s*:\s*/i, '');
  const named = /^(?:for\s+)(?<owner>[^:]+):\s*(?<rest>.+)$/i.exec(remainder)?.groups;
  const body = named?.rest ?? remainder;
  const definite = !uncertain.test(raw);
  const explicit = new RegExp(`^(?<label>${fieldWords})\\s+(?:changes?|moves?|moved|changed)\\s+from\\s+(?<old>.+?)\\s+to\\s+(?<next>.+)$`, 'i').exec(body)?.groups;
  const instead = new RegExp(`^(?<label>${fieldWords})\\s*[:=]\\s*(?<next>.+?)\\s+(?:instead of|replaces)\\s+(?<old>.+)$`, 'i').exec(body)?.groups;
  const change = explicit ?? instead;
  if (change?.label) {
    const field = asField(change.label);
    return { field, source, value: materialValue(field, change.next ?? ''), oldValue: materialValue(field, change.old ?? ''), owner: named?.owner ? canonicalName(named.owner) : null, definite };
  }
  const typed = typedField.exec(body)?.groups;
  if (!typed?.label) return;
  const field = asField(typed.label);
  return { field, source, value: materialValue(field, typed.value ?? ''), oldValue: null, owner: named?.owner ? canonicalName(named.owner) : null, definite };
}

export function unclearAuthorityStatement(source: ContextLine) {
  return source.refs.length > 0 && /^(?:amendment|revision|correction|replacement|change notice|reroute)\s*:/i.test(stripReference(source.text)) && !revisionStatement(source);
}

const clearanceKinds = /\b(?:clearance|release|authorization|permission|confirmation|approval|verification|signature|signoff|consent|receipt)\b/gi;
export function prerequisiteKeys(text: string): string[] {
  return [...new Set([...text.matchAll(clearanceKinds)].map(([name]) => name.toLowerCase()))];
}

export function prerequisiteStatements(source: ContextLine): Prerequisite[] {
  const raw = stripReference(source.text);
  const keys = prerequisiteKeys(raw);
  if (!keys.length || /\b(?:example|sample wording|historical)\b/i.test(raw)) return [];
  const status = /\b(?:pending|awaiting|outstanding|not (?:(?:yet|currently|already|been)\s+)*(?:cleared|granted|confirmed|approved|signed|on file|received|issued|complete)|has not been|not been)\b/i.test(raw) ? 'pending'
    : /\b(?:if|unless|must|requires?|before|only once|subject to|needed|will be|should be|may|could|might|possibly)\b/i.test(raw) ? 'required'
      : keys.length === 1 && /\b(?:granted|confirmed|approved|signed|verified|received|cleared|on file|completed|satisfied|issued)\b/i.test(raw) ? 'satisfied' : null;
  return status ? keys.map((key) => ({ source, key, state: status })) : [];
}
