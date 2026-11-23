import type { Candidate, Evidence, Finding, SourceDocument } from './contracts.ts';
import { calendarDate, normalizePhone } from './logistics.ts';
import { indexPacket, uniqueEvidence } from './packet-context.ts';
import { verifyCandidates } from './pipeline.ts';
import { anchorKey } from './reconcile.ts';

export function extractRuleCandidates(documents: SourceDocument[]): Candidate[] {
  return indexPacket(documents).instructions.map(({ kind, anchor, inlineDate, inlinePhone }) => ({
    kind, evidence: anchor, date: inlineDate, phone: inlinePhone,
  }));
}

type Contributor = 'rules' | 'model';
const disputeMessage = 'A proposed detail disagrees with the linked source. Confirm the stated details before approving this task.';

function proposalKey({ kind, evidence, date, phone }: Candidate) {
  return JSON.stringify([kind, anchorKey(evidence), evidence.digest, evidence.start, evidence.end, evidence.quote, calendarDate(date) ?? date, normalizePhone(phone)]);
}

export function verifyHybrid(documents: SourceDocument[], ruleCandidates: Candidate[], modelCandidates: Candidate[] = []) {
  const proposals = new Map<string, { candidate: Candidate; contributors: Set<Contributor> }>();
  for (const [kind, candidates] of [['rules', ruleCandidates], ['model', modelCandidates]] as const) {
    for (const candidate of candidates) {
      const key = proposalKey(candidate);
      const earlier = proposals.get(key);
      if (earlier) earlier.contributors.add(kind);
      else proposals.set(key, { candidate, contributors: new Set([kind]) });
    }
  }
  const merged = [...proposals.values()];
  const candidates = merged.map(({ candidate }) => candidate);
  const outcome = verifyCandidates(documents, candidates);
  const disputes = new Map<string, Evidence[]>();

  // A rejected field claim can dispute an otherwise supported instruction only
  // after the shared verifier has matched that action and its target to the line.
  const supportedByAnchor = new Map(outcome.decisions.flatMap((decision) => {
    const proposal = candidates[decision.candidateIndex]!;
    return decision.taskId && decision.evidenceValidity === 'supported'
      ? [[`${proposal.kind}:${anchorKey(proposal.evidence)}`, decision.taskId] as const] : [];
  }));
  for (const decision of outcome.decisions) {
    if (decision.evidenceValidity !== 'unsupported_field' || !merged[decision.candidateIndex]?.contributors.has('model')) continue;
    const proposal = candidates[decision.candidateIndex]!;
    const taskId = supportedByAnchor.get(`${proposal.kind}:${anchorKey(proposal.evidence)}`);
    if (taskId) disputes.set(taskId, uniqueEvidence([...(disputes.get(taskId) ?? []), ...decision.conflictingEvidence]));
  }
  for (const task of outcome.tasks) {
    const evidence = disputes.get(task.id);
    if (!evidence) continue;
    if (task.status === 'ready_for_review') task.status = 'needs_clarification';
    outcome.findings.push({
      type: 'unsupported_field', code: 'unsupported_field', category: 'context',
      taskIds: [task.id], message: disputeMessage, evidence,
    } satisfies Finding);
    for (const decision of outcome.decisions) {
      if (decision.taskId !== task.id) continue;
      decision.status = task.status;
      decision.conflictingEvidence = uniqueEvidence([...decision.conflictingEvidence, ...evidence]);
      decision.reasonCodes = [...new Set([...decision.reasonCodes.filter((code) => code !== 'source_supported'), 'unsupported_field' as const])];
      decision.reviewerChecks = [disputeMessage, ...decision.reviewerChecks];
    }
  }
  return { candidates, ...outcome, contributors: merged.map(({ contributors }) => [...contributors]), disputedTaskIds: [...disputes.keys()] };
}
