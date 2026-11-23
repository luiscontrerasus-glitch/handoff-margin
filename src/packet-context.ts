import type { Evidence, Finding, SourceDocument, SourceLine } from './contracts.ts';
import { citeLine } from './documents.ts';
import { calendarDate, dateSource, normalizeEntity, normalizePhone, placeholder, recognizeInstruction, surfaceFields } from './logistics.ts';
import type { Instruction, LocalIssue } from './logistics.ts';

type Detail = 'date' | 'location' | 'phone';
type Field = { value: string; evidence: Evidence[] };
export type SourceIssue = Omit<Finding, 'taskIds'>;
export type SourceInstruction = Instruction & {
  anchor: Evidence;
  evidence: Evidence[];
  issues: SourceIssue[];
  inlineDate: string | null;
  inlinePhone: string | null;
};

type Notice =
  | { type: 'cancellation'; visitId: string; evidence: Evidence }
  | { type: 'prohibition'; instruction: Instruction; evidence: Evidence }
  | { type: 'correction'; visitId: string; from: string; to: string; evidence: Evidence }
  | { type: 'unclear_update'; visitId: string; evidence: Evidence };

const id = '[A-Z0-9]+(?:-[A-Z0-9]+)*';
const correction = new RegExp(`^(?:Correction for visit|For visit) (${id})[:,] (${dateSource}) (?:replaces|supersedes) (${dateSource})[.!]?$`, 'i');
const formalSupersession = new RegExp(`^Visit (${id})\\. (?:The )?(${dateSource}) (?:instruction |date )?is superseded by (${dateSource})[.!]?$`, 'i');
const cancellation = new RegExp(`^(?:Visit|Appointment) (${id}) (?:is |was |has been )?cancel(?:l)?ed[.!]?$`, 'i');
const plainCancellation = new RegExp(`^(?:(?:Your |The )?appointment for visit (${id})|Visit (${id})\\. (?:Your |The )appointment) (?:is off|has been called off|is cancelled|is canceled)[.!]?$`, 'i');
const cancelCommand = new RegExp(`^(?:Cancel|Do not attend) (?:visit|appointment) (${id})[.!]?$`, 'i');
const unclearUpdate = new RegExp(`^Visit (${id})\\b[^\\n]*\\b(?:rescheduled|supersedes|superseded|replaces|updated appointment|correction|cancel(?:l)?ed|new date)\\b`, 'i');
const visitHeader = new RegExp(`^Visit (${id})[.:]?$`, 'i');
const linkedDetail = new RegExp(`^Visit (${id})[ .-]+(date|location):\\s*(.*)$`, 'i');
const departmentPhone = /^(?:Contact for )?(?<owner>[\p{L}][\p{L}\w '&-]*?)(?: (?:phone|telephone|tel))?:\s*(?<number>.+)$/iu;
const localDetail = /^(Date|Location|Condition|Prerequisite):\s*(.*)$/i;
const historical = /\b(?:historical|history|previous|cancelled|canceled|example|superseded|medication|prior instructions)\b/i;

export function isHistorical(document: SourceDocument, line: SourceLine): boolean {
  const preceding = document.lines.findLast((row) => row.page === line.page && row.line < line.line && /^[\p{L}][\p{L}\w &-]{0,60}:\s*$/u.test(row.text) && !/^(?:date|location|phone)\s*:/i.test(row.text));
  return Boolean(preceding && historical.test(preceding.text));
}

function adjacent(document: SourceDocument, line: SourceLine, step: number): SourceLine | undefined {
  return document.lines.find((row) => row.page === line.page && row.line === line.line + step);
}

function parseNotice(text: string, evidence: Evidence): Notice | undefined {
  const directive = text.replace(/^please\s*,?\s+/i, '');
  const replace = correction.exec(text);
  const supersede = formalSupersession.exec(text);
  const edit = replace ?? supersede;
  if (edit?.[1] && edit[2] && edit[3]) {
    const from = calendarDate(replace ? edit[3] : edit[2]);
    const to = calendarDate(replace ? edit[2] : edit[3]);
    if (from && to && from !== to) return { type: 'correction', visitId: edit[1].toUpperCase(), from, to, evidence };
    return { type: 'unclear_update', visitId: edit[1].toUpperCase(), evidence };
  }
  const plain = plainCancellation.exec(text);
  const cancelled = (cancellation.exec(text) ?? cancelCommand.exec(directive))?.[1] ?? plain?.[1] ?? plain?.[2];
  if (cancelled) return { type: 'cancellation', visitId: cancelled.toUpperCase(), evidence };
  const prohibition = /^(?:do not|don't|(?:(?:the\s+)?(?:family\s+)?(?:caregiver|coordinator|patient)|you)\s+(?:should not|must not))\s+(.+)$/i.exec(directive)?.[1];
  if (prohibition) {
    const instruction = recognizeInstruction(prohibition);
    if (instruction) return { type: 'prohibition', instruction, evidence };
  }
  const unclear = unclearUpdate.exec(text)?.[1];
  if (unclear) return { type: 'unclear_update', visitId: unclear.toUpperCase(), evidence };
}

function readDetail(document: SourceDocument, line: SourceLine, key: string, value: string): Field | undefined {
  const cleaned = value.trim().replace(/\.$/, '');
  const here = citeLine(document, line);
  if (key === 'location') return /^[\p{L}\w][\p{L}\w '&-]+$/u.test(cleaned) && !placeholder.test(cleaned) ? { value: cleaned, evidence: [here] } : undefined;
  if (calendarDate(cleaned)) return { value: cleaned, evidence: [here] };
  const next = adjacent(document, line, 1);
  const joined = `${cleaned} ${next?.text.trim().replace(/\.$/, '') ?? ''}`.trim();
  if (next && (!cleaned || /^(?:[A-Za-z]+(?: \d{1,2},?)?)$/.test(cleaned)) && calendarDate(joined)) {
    return { value: joined, evidence: [here, citeLine(document, next)] };
  }
}

function localDetails(document: SourceDocument, line: SourceLine, instruction: Instruction) {
  const result: Partial<Record<Detail | 'condition' | 'unknown_location', Field[]>> = {};
  for (let step = 1; step <= 4; step += 1) {
    const row = adjacent(document, line, step);
    if (!row) break;
    const detail = localDetail.exec(row.text.trim());
    if (!detail?.[1]) break;
    const key = detail[1].toLowerCase() as 'date' | 'location' | 'condition' | 'prerequisite';
    if (key === 'condition' || key === 'prerequisite') {
      (result.condition ??= []).push({ value: detail[2]?.trim() || 'The source lists a prerequisite without describing it.', evidence: [citeLine(document, row)] });
      continue;
    }
    const field = readDetail(document, row, key, detail[2] ?? '');
    if (field) (result[key] ??= []).push(field);
    else if (key === 'location') (result.unknown_location ??= []).push({ value: row.text, evidence: [citeLine(document, row)] });
    // A split value consumes the next row, so the next labeled detail stays adjacent.
    if (field?.evidence.length === 2) step += 1;
  }
  if (!instruction.date && /\bon\s*$/i.test(instruction.text)) {
    const next = adjacent(document, line, 1);
    const date = next?.text.trim().replace(/\.$/, '') ?? '';
    if (next && calendarDate(date)) (result.date ??= []).push({ value: date, evidence: [citeLine(document, next)] });
  }
  return result;
}

export function uniqueEvidence(items: Evidence[]): Evidence[] {
  const key = (item: Evidence) => `${item.documentId}:${item.page}:${item.line}:${item.start}:${item.end}`;
  return [...new Map(items.map((item) => [key(item), item])).values()];
}

function fieldKey(category: Detail, field: Field) {
  if (category === 'date') return calendarDate(field.value) ?? field.value;
  if (category === 'phone') return normalizePhone(field.value);
  return normalizeEntity(field.value);
}

export function indexPacket(documents: SourceDocument[]) {
  const rows: Array<{ document: SourceDocument; line: SourceLine; continuation?: SourceLine; instruction: Instruction; anchor: Evidence }> = [];
  const byVisit = new Map<string, Field[]>();
  const contacts = new Map<string, Field[]>();
  const notices: Notice[] = [];
  const add = (map: Map<string, Field[]>, key: string, field: Field) => map.set(key, [...(map.get(key) ?? []), field]);

  for (const document of documents) {
    for (const line of document.lines) {
      if (!line.text.trim() || isHistorical(document, line)) continue;
      const text = line.text.trim();
      const anchor = citeLine(document, line);
      const notice = parseNotice(text, anchor);
      if (notice) notices.push(notice);

      const detail = linkedDetail.exec(text);
      if (detail?.[1] && detail[2]) {
        const key = detail[2].toLowerCase();
        const field = readDetail(document, line, key, detail[3] ?? '');
        if (field) add(byVisit, `${detail[1].toUpperCase()}:${key}`, field);
      }

      const contact = departmentPhone.exec(text)?.groups;
      const number = contact?.number ? surfaceFields(contact.number).phone : null;
      if (contact?.owner && number && number === contact.number?.trim().replace(/\.$/, '') && !/^(?:phone|tel|telephone|contact)$/i.test(contact.owner)) {
        add(contacts, normalizeEntity(contact.owner), { value: number, evidence: [anchor] });
      }

      let instruction = recognizeInstruction(line.text);
      let continuation: SourceLine | undefined;
      const next = adjacent(document, line, 1);
      if (!instruction && next && !/[.!?:;]$/.test(text) && /^[a-z]/.test(next.text.trim()) && !recognizeInstruction(next.text)) {
        instruction = recognizeInstruction(`${line.text.trimEnd()} ${next.text.trim()}`);
        if (instruction) continuation = next;
      }
      if (instruction) {
        const previous = adjacent(document, line, -1);
        const headerVisit = visitHeader.exec(previous?.text.trim() ?? '')?.[1];
        rows.push({ document, line, continuation, instruction: { ...instruction, visitId: instruction.visitId ?? headerVisit?.toUpperCase() ?? null }, anchor });
      }
    }
  }

  const instructions: SourceInstruction[] = rows.map(({ document, line, continuation, instruction, anchor }) => {
    const evidence = continuation ? [anchor, citeLine(document, continuation)] : [anchor];
    const issues: SourceIssue[] = [];
    const addIssue = (issue: LocalIssue, sources = evidence) => issues.push({ ...issue, evidence: [...sources] });
    const adjacentFields = localDetails(document, continuation ?? line, instruction);
    const conditions = [...instruction.conditions, ...(adjacentFields.condition ?? []).map(({ value }) => value)];
    evidence.push(...(adjacentFields.condition ?? []).flatMap((field) => field.evidence));
    const appointment = instruction.kind === 'attend' || instruction.kind === 'schedule';
    const associated = (category: 'date' | 'location') => appointment && instruction.visitId ? byVisit.get(`${instruction.visitId}:${category}`) ?? [] : [];
    const fieldValues = {
      date: [...(adjacentFields.date ?? []), ...associated('date')],
      location: [...(adjacentFields.location ?? []), ...associated('location')],
      phone: instruction.kind === 'call_equipment' ? contacts.get(normalizeEntity(instruction.target)) ?? [] : [],
    };
    const combined = { date: instruction.date, location: instruction.location, phone: instruction.phone };
    for (const category of ['date', 'location', 'phone'] as const) {
      const sources = [...fieldValues[category]];
      const current = combined[category];
      if (current) sources.unshift({ value: current, evidence: [anchor] });
      const unique = new Set(sources.map((field) => fieldKey(category, field)));
      if (unique.size > 1) {
        combined[category] = null;
        issues.push({ type: 'contradiction', category, code: 'incompatible_instructions', message: `Confirm the conflicting ${category} values with the care team.`, evidence: uniqueEvidence([anchor, ...sources.flatMap((field) => field.evidence)]) });
      } else if (sources[0]) {
        combined[category] = sources[0].value;
        evidence.push(...sources.flatMap((field) => field.evidence));
      }
    }

    if (conditions.length || instruction.uncertain) {
      addIssue({ type: 'ambiguity', category: 'condition', code: 'unresolved_condition', message: 'Confirm whether the stated prerequisite or alternative applies before assigning this task.' });
    }
    if ((instruction.unclearDate && (!combined.date || Boolean(instruction.date) || !/\bon\s*$/i.test(instruction.text))) || (combined.date && !calendarDate(combined.date))) {
      addIssue({ type: 'ambiguity', category: 'date', code: 'unclear_detail', message: 'Confirm the date or timing stated in the source.' });
    } else if (instruction.kind === 'attend' && !combined.date && !issues.some((issue) => issue.category === 'date')) {
      addIssue({ type: 'missing_detail', category: 'date', code: 'missing_detail', message: 'The instruction says to attend a visit but gives no date.' });
    }
    if (instruction.contactUnclear) {
      addIssue({ type: 'ambiguity', category: 'phone', code: 'unclear_detail', message: 'Confirm the contact written in the instruction.' });
    } else if (instruction.kind === 'call_equipment' && !combined.phone && !issues.some((issue) => issue.category === 'phone')) {
      addIssue({ type: 'missing_detail', category: 'phone', code: 'missing_detail', message: 'Confirm the phone number for the named equipment desk.' });
    }
    if (!combined.location && (instruction.unclearLocation || adjacentFields.unknown_location?.length) && !issues.some((issue) => issue.category === 'location')) {
      addIssue({ type: 'missing_detail', category: 'location', code: 'missing_detail', message: 'Confirm the location referenced by the instruction.' },
        uniqueEvidence([...evidence, ...(adjacentFields.unknown_location ?? []).flatMap((field) => field.evidence)]));
    }
    return { ...instruction, ...combined, conditions, inlineDate: instruction.date, inlinePhone: instruction.phone, anchor, evidence: uniqueEvidence(evidence), issues };
  });
  return { instructions, notices };
}

export type PacketIndex = ReturnType<typeof indexPacket>;
