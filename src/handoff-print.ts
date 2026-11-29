import { projectCoordination } from './coordination.ts';
import type { WorkflowStore } from './workflow.ts';

type Packet = NonNullable<ReturnType<WorkflowStore['workspace']>['active']>;
const html = (value: string) => value.replace(/[&<>"']/g, (character) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
const dateFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
const printedDate = (value: string) => dateFormat.format(new Date(value));
const labels = { approved: 'Approved', assigned: 'Assigned', completed: 'Completed' };

export function renderHandoff(packet: Packet) {
  const { tasks, questions } = projectCoordination(packet);
  const sources = (evidence: typeof tasks[number]['evidence']) => evidence.length
    ? `<ul class="references">${evidence.map((ref) => `<li><blockquote>${html(ref.quote)}</blockquote>
      <a href="/api/packets/${encodeURIComponent(packet.id)}/sources/${encodeURIComponent(ref.documentId)}">${html(ref.filename)}</a>
      · p. ${ref.page}, line ${ref.line}</li>`).join('')}</ul>`
    : '<p class="muted">No exact source excerpt available.</p>';
  const handoff = tasks.map((task) => {
    const date = task.deadline ? `Due ${printedDate(task.deadline)}` : task.date
      ? `${printedDate(task.date)} · ${task.time ?? 'Time not specified'}` : 'Unscheduled';
    const status = labels[task.status as keyof typeof labels];
    return `<article><h3>${html(task.description)}</h3><p class="task-meta"><strong>${status}</strong> · ${html(task.assignee ?? 'Unassigned')} · ${date}${task.location ? ` · ${html(task.location)}` : ''}</p>${sources(task.evidence)}</article>`;
  }).join('');
  const hold = questions.map((entry) => `<article><h3>${html(entry.question)}</h3><p class="hold-status">${html(entry.status)}</p>
    ${entry.reasons.map((reason) => `<p>${html(reason)}</p>`).join('')}${sources(entry.evidence)}</article>`).join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Serlen · Fictional caregiver handoff</title>
<link rel="stylesheet" href="/handoff-print.css">
<script defer src="/handoff-print.js"></script>
</head>
<body><main>
<header>
  <div><p class="wordmark">serlen<span>.</span></p>
  <h1>Caregiver handoff</h1><p class="packet-name">${html(packet.label)} · Fictional research example</p></div>
  <button type="button" id="print-handoff">Print / save PDF</button>
</header>
<section class="approved">
  <h2>Approved tasks</h2>
  ${handoff || '<p>No tasks have been approved in this packet.</p>'}
</section>
<section class="unresolved">
  <h2>Unresolved questions</h2>
  <p class="hold-status">On hold. Ask the care team to clarify before acting.</p>
  ${hold || '<p>No unresolved questions were identified in this packet.</p>'}
</section>
<footer>Fictional logistics demonstration. Research prototype without clinical validation.</footer>
</main></body></html>`;
}
