import type { PacketLabels } from './benchmark.ts';
import type { Evidence, SourceDocument } from './contracts.ts';
import type { EvaluationArchive, scoreArchive } from './evaluation.ts';

export function buildErrorLedger(archive: EvaluationArchive, gold: PacketLabels[], report: ReturnType<typeof scoreArchive>) {
  return report.systems.flatMap(({ system, rows }) => rows.flatMap((row) => {
    const packet = archive.packets.find(({ id }) => id === row.packetId)!;
    const labels = gold.find(({ packetId }) => packetId === row.packetId)!;
    const output = packet.systems[system]!;
    const link = (ref: Evidence) => ({ ...ref, filename: packet.documents.find(({ id }) => id === ref.documentId)?.filename ?? null });
    const source = (document: SourceDocument, evidence: Evidence) => document.id === evidence.documentId && document.digest === evidence.digest;

    return row.errors.map(({ kind, stage, id, detail, detailRef }) => {
      const goldTask = labels.tasks.find((task) => task.id === detailRef?.goldId);
      const goldFinding = detailRef?.goldFindingIndex === undefined ? undefined : labels.findings[detailRef.goldFindingIndex];
      const predicted = output.tasks.find((task) => task.id === detailRef?.predictedId);
      const predictedFinding = detailRef?.predictedFindingIndex === undefined ? undefined : output.findings[detailRef.predictedFindingIndex];
      const decisions = output.decisions?.filter((decision) => {
        if (detailRef?.candidateIndex !== undefined) return decision.candidateIndex === detailRef.candidateIndex;
        if (predicted) return decision.taskId === predicted.id;
        const candidate = output.candidates[decision.candidateIndex];
        return Boolean(goldTask && candidate && candidate.kind === goldTask.kind && (goldTask.actionEvidence ?? goldTask.evidence.slice(0, 1)).some((anchor) =>
          candidate.evidence.page === anchor.page && candidate.evidence.line === anchor.line
          && packet.documents.some((document) => document.filename === anchor.filename && source(document, candidate.evidence))));
      }) ?? [];
      const proposal = detailRef?.candidateIndex === undefined ? undefined : output.candidates[detailRef.candidateIndex];
      const rawCitation = proposal?.evidence ?? predicted?.evidence[0];
      const excluded = !goldTask && rawCitation ? labels.excluded?.find((row) => row.evidence.some(({ filename, page, line }) =>
        rawCitation.page === page && rawCitation.line === line && packet.documents.some((document) => document.filename === filename && source(document, rawCitation)))) : undefined;
      return {
        packetId: row.packetId, scenarioFamily: row.scenarioFamily, sourceTemplateFamilies: labels.sourceTemplateFamilies ?? [row.templateFamily],
        extractor: system, errorCategory: kind, reference: id,
        phase: kind === 'wrong_fields' || decisions.some(({ evidenceValidity }) => evidenceValidity === 'unsupported_field' || evidenceValidity === 'unsupported_action')
          ? 'interpretation' : stage,
        gate: system === 'qwen_unverified' ? 'not_applied' : 'applied',
        consequence: kind.endsWith('_eligible') ? 'unsafe_eligibility' : kind === 'valid_blocked' || kind === 'valid_omitted' ? 'coverage' : 'diagnostic',
        expectedState: goldTask?.expectedState ?? (excluded ? 'excluded' : goldFinding ? goldFinding.type : 'no_matching_gold_assertion'),
        actualState: predicted?.status ?? (predictedFinding?.type ?? (decisions.length ? decisions[0]!.status : proposal ? 'proposed' : 'not_emitted')),
        expectedTask: goldTask ?? null, expectedExclusion: excluded ?? null,
        expectedFinding: goldFinding ?? null, actualFinding: predictedFinding ?? null, actualTask: predicted ?? null,
        sourceEvidence: [...(goldTask?.evidence ?? excluded?.evidence ?? []), ...(goldFinding?.evidence ?? []),
          ...(goldFinding?.taskIds.flatMap((taskId) => labels.tasks.find((task) => task.id === taskId)?.evidence ?? []) ?? [])],
        actualCitations: (predicted?.evidence ?? (rawCitation ? [rawCitation] : [])).map(link),
        verifierDecisions: decisions,
        proposedQuote: detail ?? proposal?.evidence.quote ?? null,
      };
    });
  }));
}
