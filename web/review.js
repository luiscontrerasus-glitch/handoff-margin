import { mountCoordination } from './coordination.js';
import { mountExplore } from './explore.js';

const states = {
  ready_for_review: 'Ready for review',
  needs_clarification: 'Needs clarification',
  cancelled: 'Cancelled',
  superseded: 'Superseded',
  rejected: 'Rejected',
  approved: 'Approved',
  assigned: 'Assigned',
  completed: 'Completed',
};
const documentNames = { 'discharge.pdf': 'Discharge instructions', 'scheduling.txt': 'Clinic scheduling note' };
const harborDocumentNames = { 'harbor-instructions.pdf': 'Harbor Home instructions', 'harbor-updates.txt': 'Harbor Home desk updates' };
const actionNames = { attend: 'Attend', schedule: 'Schedule', print: 'Print', bring: 'Bring', submit: 'Submit', call_equipment: 'Call', pick_up: 'Pick up' };
const get = (id) => document.getElementById(id);

function element(tag, label, className) {
  const result = document.createElement(tag);
  if (label) result.textContent = label;
  if (className) result.className = className;
  return result;
}

function uniqueReferences(references) {
  return [...new Map(references.map((reference) => [referenceKey(reference), reference])).values()];
}

function referenceKey({ documentId, digest, page, line, start, end }) {
  return `${documentId}:${digest}:${page}:${line}:${start}:${end}`;
}

function makeSourceLine(line, references) {
  const paragraph = element('p', null, 'document-line');
  const number = element('span', String(line.line).padStart(2, '0'), 'line-number');
  number.setAttribute('aria-hidden', 'true');
  const text = element('span');
  paragraph.append(number, text);
  if (!references.length) {
    text.textContent = line.text;
    return paragraph;
  }
  paragraph.classList.add('is-cited');
  let start = 0;
  for (const reference of references.toSorted((left, right) => left.start - right.start || right.end - left.end)) {
    if (reference.end <= start) continue;
    text.append(line.text.slice(start, reference.start));
    text.append(element('mark', line.text.slice(Math.max(start, reference.start), reference.end)));
    start = reference.end;
  }
  text.append(line.text.slice(start));
  return paragraph;
}

const handoffStates = new Set(['approved', 'assigned', 'completed']);
const filters = [...document.querySelectorAll('[data-filter]')];
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const taskDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
const taskTime = new Intl.DateTimeFormat('en-US', { timeStyle: 'short', timeZone: 'UTC' });
const eventLabels = { approved: 'Approved by demo coordinator', assigned: 'Assigned', reassigned: 'Reassigned', completed: 'Marked completed', clarification_recorded: 'Clarification recorded', clarification_reviewed: 'Provenance reviewed' };
let model = null;
const pages = ['home', 'explore', 'playground', 'review', 'handoff', 'research'];
function readPage() {
  const hash = location.hash.slice(1);
  if (hash === 'upload') return 'home';
  return pages.includes(hash) ? hash : null;
}
let page = readPage();
let mode = page === 'handoff' ? 'handoff' : 'review';
let filter = 'all';
let selectedId = null;
let activeDocument = null;
let busy = false;
let pendingFiles = [];
let sourceBack = null;

function makeButton(label, className, handler) {
  const button = element('button', label, className);
  button.type = 'button';
  if (handler) button.addEventListener('click', handler);
  return button;
}

function headingName(packet, source) {
  if (harborDocumentNames[source.filename] && Object.hasOwn(harborDocumentNames, source.filename)) return harborDocumentNames[source.filename];
  return packet.label === 'North Clinic sample' && Object.hasOwn(documentNames, source.filename) ? documentNames[source.filename] : source.filename;
}

function message(text, error = false, loading = false, offerHandoff = false) {
  const notice = get('notice');
  get('notice-text').textContent = text;
  get('notice-handoff').hidden = !offerHandoff;
  notice.classList.toggle('error', error);
  notice.classList.toggle('loading', loading);
  notice.hidden = !text;
}

async function api(path, body) {
  const response = await fetch(path, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw Object.assign(new Error(data?.error || 'The workspace could not finish this action. Try again.'), { status: response.status });
  return data;
}

async function work(trigger, operation, { loading, success, after, activate, offerHandoff } = {}) {
  if (busy) return;
  busy = true;
  if (trigger) trigger.disabled = true;
  get('choose-files').disabled = get('synthetic').disabled = get('new-packet').disabled = true;
  message(loading ?? '', false, Boolean(loading));
  if (loading) get('upload-form').setAttribute('aria-busy', 'true');
  try {
    const next = await operation();
    if (next.active?.id !== model?.active?.id) {
      selectedId = activeDocument = null;
      coordination.reset();
      filter = 'all';
    }
    model = next;
    if (activate) setMode('review', false);
    get('retry-workspace').hidden = true;
    render();
    message(success ?? '', false, false, offerHandoff && (page ?? 'review') === 'review');
    after?.();
  } catch (error) {
    if (model?.sampleOnly && error.status === 404) {
      const state = await api('/api/workspace').catch(() => null);
      if (state && !state.active) {
        model = state;
        render();
        const empty = get('workspace-empty');
        if (!empty.hidden) empty.querySelector('[data-open-example]').focus();
        else if (!get('intake').hidden) get('open-example').focus();
      }
    }
    message(error instanceof TypeError ? 'Could not reach the workspace. Check that it is running and try again.' : error.message, true);
    get('retry-workspace').hidden = Boolean(model);
  } finally {
    if (trigger) trigger.disabled = false;
    get('choose-files').disabled = get('synthetic').disabled = get('new-packet').disabled = false;
    busy = false;
    get('upload-form').removeAttribute('aria-busy');
    updateUploadButton();
  }
}

function taskAction(trigger, task, data, success) {
  const id = model.active.id;
  return work(trigger, () => api(`/api/packets/${id}/tasks/${task.id}`, data), { success, offerHandoff: data.action === 'approve', after: () => {
    const next = get('notice-handoff');
    if (!next.hidden) { next.focus(); return; }
    const row = get('task-list').querySelector(`[data-task="${task.id}"]`);
    const target = row?.closest('.task-card')?.querySelector('h3') ?? get('review-heading');
    target.focus({ preventScroll: true });
  } });
}

function setMode(value, repaint = true) {
  mode = value;
  if (page !== value) history.pushState(null, '', `#${value}`);
  page = value;
  filter = 'all';
  activeDocument = null;
  if (repaint) render();
}

function refsFor(packet, task) {
  const related = packet.decisions.filter((decision) => decision.taskId === task?.id);
  return [...(task?.evidence ?? []), ...related.flatMap((decision) => [...decision.conflictingEvidence, ...decision.supersessionEvidence])];
}

function titleFor(task) {
  return `${actionNames[task.kind]} ${task.target.replace(/^(?:the|your|a|an)\s+/i, '')}`;
}

function reviewRows(packet, tasks) {
  const rows = new Map(tasks.map((task) => [task.id, { task }]));
  const conflicts = packet.findings.filter(({ type, category }) => type === 'contradiction' && category === 'location');
  const context = new Map((packet.contextDecisions ?? []).map((record) => [record.taskId, record]));
  for (const finding of conflicts) {
    if (finding.taskIds.length !== 2) continue;
    const [first, second] = finding.taskIds.map((id) => rows.get(id)?.task);
    if (!first || !second || first.id === second.id) continue;
    if ([first, second].some(({ kind, workflowStatus, location }) => kind !== 'submit' || workflowStatus !== 'needs_clarification' || !location)) continue;
    if (first.location.toLowerCase() === second.location.toLowerCase()) continue;
    if (['target', 'visitId', 'date', 'time', 'phone'].some((field) => first[field] !== second[field])) continue;
    if (conflicts.some((other) => other !== finding && other.taskIds.some((id) => finding.taskIds.includes(id)))) continue;
    const exactConflict = new Set(finding.evidence.map(referenceKey));
    const alternatives = [first, second].map((task) => {
      const location = context.get(task.id)?.material.find(({ field, value }) => field === 'location' && value === task.location);
      const sources = new Set(location?.evidence.filter((ref) => exactConflict.has(referenceKey(ref))).map(({ documentId }) => documentId));
      return { task, documents: packet.documents.filter(({ id }) => sources.has(id)) };
    });
    if (alternatives.some(({ documents }) => !documents.length)) continue;
    // Keep the first queue position. The finding links the outputs, and both original task IDs stay actionable only through their existing clarification forms.
    const [lead, follower] = tasks.filter(({ id }) => finding.taskIds.includes(id));
    rows.set(lead.id, { task: lead, alternatives, finding });
    rows.delete(follower.id);
  }
  return [...rows.values()];
}

function renderFacts(task) {
  const date = task.date && new Date(`${task.date} UTC`);
  const time = task.time && /^\d{2}:\d{2}$/.test(task.time) && new Date(`2000-01-01T${task.time}:00Z`);
  const locationLabel = task.kind === 'submit' ? 'Destination' : task.kind === 'pick_up' ? 'Pickup' : 'Place';
  const fields = [
    ['Date', date && Number.isFinite(date.valueOf()) ? taskDate.format(date) : task.date],
    ['Time', time && Number.isFinite(time.valueOf()) ? taskTime.format(time) : task.time],
    [locationLabel, task.location], ['Phone', task.phone],
  ].filter(([, value]) => value);
  if (!fields.length) return null;
  const facts = element('dl', null, 'task-facts');
  for (const [label, value] of fields) {
    const cell = element('div');
    cell.append(element('dt', label), element('dd', value));
    facts.append(cell);
  }
  return facts;
}

function renderSources(packet, task, additionalEvidence = []) {
  const tabs = get('source-tabs');
  const documents = get('documents');
  const refs = uniqueReferences([...refsFor(packet, task), ...additionalEvidence]);
  const selection = get('source-selection');
  selection.textContent = task ? titleFor(task) : '';
  selection.hidden = !task;
  get('source-return').hidden = !task && !sourceBack;
  get('source-return').classList.toggle('coordination-return', Boolean(sourceBack));
  tabs.replaceChildren();
  documents.replaceChildren();
  const extractor = packet.model === 'indexed-logistics-rules-v2' ? 'Rules + verification'
    : packet.model === 'packet-context-v3-experimental' ? 'v3 packet verification'
    : packet.model === 'logistics-evidence-v2-experimental' ? 'Experimental v2 · source verification'
    : packet.model === 'local-softmax-v1' ? 'Earlier classifier + verification' : '';
  const count = `${packet.documents.length} ${packet.documents.length === 1 ? 'document' : 'documents'}`;
  get('source-count').textContent = [count, extractor].filter(Boolean).join(' · ');
  for (const [id, title] of [[null, refs.length ? 'Linked passages' : 'All sources'], ...packet.documents.map((doc) => [doc.id, headingName(packet, doc)])]) {
    const button = makeButton(title, null, () => {
      activeDocument = id;
      renderSources(packet, task, additionalEvidence);
      tabs.querySelector('[aria-pressed="true"]')?.focus();
    });
    button.setAttribute('aria-pressed', String(activeDocument === id));
    tabs.append(button);
  }
  for (const source of packet.documents) {
    if (activeDocument ? source.id !== activeDocument : refs.length && !refs.some((ref) => ref.documentId === source.id)) continue;
    const panel = element('article', null, 'document');
    const header = element('div', null, 'document-header');
    header.append(element('h3', headingName(packet, source)));
    const original = element('a', 'Download original', 'original-link');
    original.href = `/api/packets/${packet.id}/sources/${source.id}`;
    original.download = source.filename;
    header.append(original);
    const excerpt = activeDocument === null && refs.length > 0;
    const references = refs.filter((ref) => ref.documentId === source.id);
    const pagination = source.pages === 1 ? 'Page 1' : `${source.pages} pages`;
    const label = excerpt ? `${references.length} cited ${references.length === 1 ? 'range' : 'ranges'} · ${pagination}` : pagination;
    panel.append(header, element('p', label, 'document-meta'));
    let page = 0;
    for (const line of source.lines) {
      if (!line.text.trim()) continue;
      if (excerpt && !references.some((ref) => ref.page === line.page && Math.abs(ref.line - line.line) <= 1)) continue;
      if (page !== line.page && source.pages > 1) panel.append(element('h4', `Page ${line.page}`, 'page-label'));
      page = line.page;
      panel.append(makeSourceLine(line, references.filter((ref) => ref.page === line.page && ref.line === line.line)));
    }
    documents.append(panel);
  }
}

function addField(form, label, name, type, options) {
  const wrapper = element('label', null, 'field');
  wrapper.append(element('span', label));
  const input = element(options ? 'select' : type === 'textarea' ? 'textarea' : 'input');
  if (!options && type !== 'textarea') input.type = type;
  input.name = name;
  input.required = true;
  for (const [value, title] of options ?? []) {
    const option = element('option', title);
    option.value = value;
    input.append(option);
  }
  wrapper.append(input);
  form.append(wrapper);
  return input;
}

function clarificationForm(task, sourceLabel) {
  const section = element('details', null, 'task-details');
  const summary = element('summary', 'Record clarification');
  if (sourceLabel) summary.setAttribute('aria-label', `Record clarification for ${sourceLabel}`);
  section.append(summary);
  const form = element('form', null, 'clarification-form');
  addField(form, 'Fictional care team contact', 'attributedTo', 'text').maxLength = 160;
  addField(form, 'How it was received', 'channel', null, [['phone', 'Phone'], ['written_note', 'Written note'], ['in_person', 'In person'], ['other', 'Other']]);
  const now = new Date();
  addField(form, 'When it was received', 'receivedAt', 'datetime-local').value = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  addField(form, 'What the care team said', 'statement', 'textarea').maxLength = 2000;
  const save = element('button', 'Save clarification', 'button secondary');
  save.type = 'submit';
  form.append(save);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(form));
    fields.receivedAt = new Date(fields.receivedAt).toISOString();
    taskAction(save, task, { action: 'record_clarification', ...fields }, 'Clarification saved. The task still needs review by the care team.');
  });
  section.append(form);
  for (const record of task.clarifications) {
    const entry = element('div', null, 'clarification-entry');
    entry.append(element('strong', record.attributedTo), element('p', `${record.channel.replaceAll('_', ' ')} · ${dateTime.format(new Date(record.receivedAt))}`));
    entry.append(element('p', record.statement));
    if (record.reviews.length) entry.append(element('p', 'Provenance checked', 'provenance-label'));
    else {
      const verify = makeButton('Verify provenance', 'button secondary', () => {
        taskAction(verify, task, { action: 'review_clarification', recordId: record.id, note: 'Demo coordinator reviewed the recorded source, time, and channel.' }, 'Provenance reviewed. The task remains blocked.');
      });
      entry.append(verify);
    }
    section.append(entry);
  }
  return section;
}

function evidenceButton(packet, task, card, label, additionalEvidence = []) {
  const source = makeButton(label, 'evidence-button', () => {
    selectedId = task.id;
    activeDocument = null;
    sourceBack = null;
    get('source-return').querySelector('button').textContent = 'Back to task';
    for (const other of get('task-list').children) other.classList.toggle('selected', other === card);
    renderSources(packet, task, additionalEvidence);
    if (get('source-return').getClientRects().length) {
      const passages = get('evidence-region');
      passages.focus({ preventScroll: true });
      passages.scrollIntoView({ block: 'start' });
    } else get('source-heading').focus();
  });
  source.setAttribute('aria-controls', 'evidence-region');
  source.setAttribute('aria-label', `${label} for ${titleFor(task)}`);
  return source;
}

function conflictCard(packet, { task, alternatives, finding }) {
  const card = element('article', null, `task-card conflict-card${task.id === selectedId ? ' selected' : ''}`);
  const heading = element('h3', titleFor(task));
  heading.tabIndex = -1;
  card.append(element('span', states.needs_clarification, 'pill needs_clarification'), heading);
  card.append(element('p', finding.message, 'reviewer-check'));
  const actions = element('div', null, 'task-actions');
  actions.append(evidenceButton(packet, task, card, 'Compare evidence', finding.evidence));
  card.append(actions);
  const list = element('ul', null, 'conflict-alternatives');
  for (const { task: alternative, documents } of alternatives) {
    const item = element('li');
    item.dataset.task = alternative.id;
    const source = documents.map((doc) => headingName(packet, doc)).join(', ');
    item.append(element('strong', alternative.location), element('p', source, 'conflict-source'));
    if (!model.sampleOnly) item.append(clarificationForm(alternative, `${alternative.location}, ${source}`));
    list.append(item);
  }
  card.append(list);
  return card;
}

function taskCard(packet, task) {
  const details = packet.decisions.find(({ taskId }) => taskId === task.id);
  const card = element('article', null, `task-card${task.id === selectedId ? ' selected' : ''}`);
  card.dataset.task = task.id;
  const state = task.workflowStatus;
  card.append(element('span', states[state], `pill ${state}`));
  const heading = element('h3', titleFor(task));
  heading.tabIndex = -1;
  card.append(heading);
  if (task.assignee) card.append(element('p', `Assigned to ${task.assignee}`, 'reviewer-check'));
  else if (state !== 'ready_for_review' && state !== 'approved' && details?.reviewerChecks[0]) card.append(element('p', details.reviewerChecks[0], 'reviewer-check'));
  const facts = renderFacts(task);
  if (facts) card.append(facts);

  const actions = element('div', null, 'task-actions');
  actions.append(evidenceButton(packet, task, card, state === 'needs_clarification' ? 'Compare evidence' : 'View evidence'));
  if (state === 'ready_for_review') {
    const approve = makeButton('Approve task', 'button primary', () => taskAction(approve, task, { action: 'approve' }, 'Task approved. It is now in the handoff.'));
    actions.append(approve);
  } else if (state === 'assigned') {
    const complete = makeButton('Mark completed', 'button primary', () => taskAction(complete, task, { action: 'complete' }, 'Task marked completed.'));
    actions.append(complete);
  }
  card.append(actions);
  if (state === 'approved' || state === 'assigned') {
    const form = element('form', null, 'assignment-form');
    const reassign = state === 'assigned';
    const names = model.caregivers.filter((name) => !reassign || name !== task.assignee);
    const caregiver = addField(form, reassign ? 'Change caregiver' : 'Fictional caregiver', 'caregiver', null, [['', 'Select caregiver'], ...names.map((name) => [name, name])]);
    const assign = element('button', reassign ? 'Reassign task' : 'Assign task', `button ${reassign ? 'secondary' : 'primary'}`);
    assign.type = 'submit';
    form.append(assign);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      taskAction(assign, task, { action: reassign ? 'reassign' : 'assign', caregiver: caregiver.value }, `Task ${reassign ? 'reassigned' : 'assigned'} to ${caregiver.value}.`);
    });
    card.append(form);
  }
  if (details && (details.reviewerChecks.length > 1 || details.missingInformation.length || details.conditions.length)) {
    const explanation = element('details', null, 'task-details');
    explanation.append(element('summary', 'Review details'));
    for (const check of details.reviewerChecks) explanation.append(element('p', check));
    if (details.missingInformation.length) explanation.append(element('p', `Missing ${details.missingInformation.join(', ')}.`));
    for (const condition of details.conditions) explanation.append(element('p', condition));
    card.append(explanation);
  }
  if (state === 'needs_clarification' && !model.sampleOnly) card.append(clarificationForm(task));
  if (task.history.length) {
    const history = element('details', null, 'task-details');
    history.append(element('summary', 'Review history'));
    const events = element('ul', null, 'history-list');
    for (const event of task.history) {
      const row = element('li');
      row.append(element('span', event.caregiver ? `${eventLabels[event.type]} to ${event.caregiver}` : eventLabels[event.type]));
      row.append(element('time', dateTime.format(new Date(event.at))));
      events.append(row);
    }
    history.append(events);
    card.append(history);
  }
  return card;
}

function render() {
  const packet = model?.active;
  const sampleOnly = Boolean(model?.sampleOnly);
  const view = page ?? (packet ? 'review' : 'home');
  const inWorkspace = view === 'review' || view === 'handoff';
  const playground = view === 'playground';
  const inExplore = view === 'explore' || playground;
  document.title = `Serlen · ${{ home: 'Discharge review', explore: 'Scenario library', playground: 'Verification playground', review: 'Task review', handoff: 'Caregiver handoff', research: 'Research Lab' }[view]}`;
  for (const link of document.querySelectorAll('.product-nav a')) {
    if (link.dataset.page === (playground ? 'explore' : view)) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  get('explore-page').hidden = !inExplore;
  get('explore-title').textContent = playground ? 'Verification playground' : 'Scenario library';
  get('explore-description').textContent = playground
    ? 'Change a fictional instruction and compare the decisions. Playground results are separate from your handoff.'
    : 'Choose a fictional packet to review.';
  get('scenario-section').hidden = playground;
  get('playground').hidden = !playground;
  get(playground ? 'scenarios-view' : 'playground-view').removeAttribute('aria-current');
  get(playground ? 'playground-view' : 'scenarios-view').setAttribute('aria-current', 'page');
  get('research-page').hidden = view !== 'research';
  if (inExplore) void exploration.loadExplore();
  if (view === 'research') void exploration.loadResearch();
  get('new-packet').hidden = !packet || sampleOnly || !inWorkspace;
  get('upload-panel').hidden = !model || sampleOnly;
  get('sample-only-note').hidden = !sampleOnly;
  get('intake').classList.toggle('sample-only', sampleOnly);
  get('packet-switcher').hidden = sampleOnly && model.packets.length < 2;
  get('new-packet').setAttribute('aria-expanded', 'false');
  get('workspace-shell').hidden = !packet || !inWorkspace;
  get('intake').hidden = view !== 'home';
  get('workspace-empty').hidden = Boolean(packet) || !inWorkspace;
  get('workspace-empty-title').textContent = view === 'handoff' ? 'Caregiver handoff' : 'Review discharge tasks';
  get('workspace-empty-hint').textContent = view === 'handoff'
    ? 'Open a fictional packet and approve a task to start a handoff.'
    : 'Open a fictional packet to review tasks alongside their source documents.';
  get('workspace-empty-upload').hidden = !model || sampleOnly;
  if (!packet || !inWorkspace) return;
  mode = view;
  sourceBack = null;
  get('source-return').querySelector('button').textContent = 'Back to task';
  const { current, visible } = coordination.draw(model, mode);
  const handoff = packet.tasks.filter((task) => handoffStates.has(task.workflowStatus));
  const remaining = reviewRows(packet, packet.tasks.filter((task) => !handoffStates.has(task.workflowStatus)));
  const display = (mode === 'handoff' ? handoff.filter(({ id }) => visible.has(id)).map((task) => ({ task })) : remaining).filter(({ task }) => filter === 'all' || filter === task.workflowStatus)
    .toSorted((a, b) => Number(b.task.workflowStatus === 'ready_for_review') - Number(a.task.workflowStatus === 'ready_for_review')
      || Number(b.task.workflowStatus === 'needs_clarification') - Number(a.task.workflowStatus === 'needs_clarification'));
  const selected = display.find(({ task }) => task.id === selectedId) ?? display[0];
  selectedId = selected?.task.id ?? null;
  get('summary').replaceChildren();
  for (const [state, label, count] of [
    ['needs_clarification', 'To clarify', remaining.filter(({ task }) => task.workflowStatus === 'needs_clarification').length],
    ['ready_for_review', 'Ready for review', remaining.filter(({ task }) => task.workflowStatus === 'ready_for_review').length],
    ['in_handoff', 'In handoff', handoff.length],
  ]) {
    const item = element('li', null, `summary-item ${state}`);
    item.append(element('strong', String(count)), ` ${label}`);
    get('summary').append(item);
  }
  get('review-heading').textContent = mode === 'handoff' ? 'Caregiver handoff' : 'Task review';
  get('review-heading').tabIndex = -1;
  filters[0].parentElement.hidden = mode !== 'review' || current !== 'tasks';
  for (const item of filters) item.setAttribute('aria-pressed', String(item.dataset.filter === filter));
  const picker = get('packets');
  get('workspace-title').textContent = packet.label;
  picker.replaceChildren(...model.packets.map(({ id, label }) => Object.assign(element('option', label), { value: id, selected: id === packet.id })));

  const list = get('task-list');
  list.hidden = current !== 'tasks';
  list.replaceChildren();
  if (current === 'tasks' && !display.length) {
    const empty = element('div', null, 'empty');
    const title = mode === 'handoff' ? (handoff.length ? 'No tasks for this caregiver' : 'Nothing in the handoff yet') : !packet.tasks.length ? 'No supported tasks found' : filter === 'needs_clarification' ? 'No tasks need clarification' : filter === 'ready_for_review' ? 'No tasks are ready for review' : 'No tasks left to review';
    const hint = mode === 'handoff' ? (handoff.length ? 'Choose Everyone to see all approved tasks.' : 'Approve a task in Review to assign it here.') : !packet.tasks.length ? 'The original documents are available to review.' : filter === 'all' && handoff.length ? 'Open Handoff to see approved work.' : '';
    empty.append(element('h3', title));
    if (hint) empty.append(element('p', hint));
    if (mode === 'handoff' && !handoff.length) empty.append(makeButton('Go to Review', 'button secondary', () => { setMode('review'); get('review-heading').focus(); }));
    list.append(empty);
  }
  if (current === 'tasks') for (const row of display) list.append(row.finding ? conflictCard(packet, row) : taskCard(packet, row.task));
  const other = packet.findings.filter(({ taskIds }) => !taskIds.length);
  get('other-findings').hidden = mode !== 'review' || current !== 'tasks' || !other.length;
  get('other-findings-list').replaceChildren(...other.map(({ message: reason, evidence }) => {
    const group = element('div', null, 'other-finding');
    group.append(element('p', reason));
    for (const reference of evidence) group.append(element('blockquote', reference.quote));
    return group;
  }));
  renderSources(packet, current === 'tasks' ? selected?.task : undefined, current === 'tasks' ? selected?.finding?.evidence : undefined);
}

function encodeFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve({ name: file.name, base64: reader.result.split(',')[1] }), { once: true });
    reader.addEventListener('error', () => reject(new Error(`Could not read ${file.name}.`)), { once: true });
    reader.readAsDataURL(file);
  });
}

function updateUploadButton() {
  get('analyze').disabled = busy || pendingFiles.length === 0 || !get('synthetic').checked;
}

function renderPendingFiles() {
  const list = get('selected-files');
  list.hidden = pendingFiles.length === 0;
  list.replaceChildren(...pendingFiles.map((file, index) => {
    const item = element('li', null, 'file-entry');
    const remove = makeButton('×', 'file-remove', () => {
      if (busy) return;
      pendingFiles.splice(index, 1);
      get('synthetic').checked = false;
      renderPendingFiles();
      const nearest = list.querySelectorAll('button')[Math.min(index, pendingFiles.length - 1)] ?? get('choose-files');
      nearest.focus();
    });
    remove.setAttribute('aria-label', `Remove ${file.name}`);
    item.append(element('span', null, 'file-symbol'), element('span', file.name, 'file-entry-name'),
      element('span', `${Math.max(1, Math.round(file.size / 1024))} KiB`, 'file-entry-size'), remove);
    return item;
  }));
  get('choose-files').textContent = pendingFiles.length ? 'Change files' : 'Choose files';
  updateUploadButton();
}

function selectFiles(selection) {
  const files = [...selection];
  if (busy || !files.length) return;
  // A replacement selection always needs its own fictional-data confirmation.
  pendingFiles = [];
  get('synthetic').checked = false;
  renderPendingFiles();
  if (files.length > 2 || files.some((file) => file.size > 2 * 1024 * 1024)) {
    message('Choose one or two documents, each 2 MiB or smaller.', true);
    return;
  }
  if (files.some((file) => !/\.(txt|pdf)$/i.test(file.name) || !file.size || file.name.length > 120)) {
    message('Choose a nonempty PDF or TXT with a filename of 120 characters or fewer.', true);
    return;
  }
  message('');
  pendingFiles = files;
  renderPendingFiles();
}

get('choose-files').addEventListener('click', () => get('packet-files').click());
get('packet-files').addEventListener('change', (event) => {
  selectFiles(event.currentTarget.files);
  event.currentTarget.value = '';
});
get('synthetic').addEventListener('change', updateUploadButton);
get('dropzone').addEventListener('dragover', (event) => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  event.currentTarget.classList.add('is-dragging');
});
get('dropzone').addEventListener('dragleave', (event) => {
  if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.classList.remove('is-dragging');
});
get('dropzone').addEventListener('drop', (event) => {
  event.preventDefault();
  event.currentTarget.classList.remove('is-dragging');
  if (!busy) selectFiles(event.dataTransfer.files);
});

get('new-packet').addEventListener('click', (event) => {
  get('intake').hidden = !get('intake').hidden;
  event.currentTarget.setAttribute('aria-expanded', String(!get('intake').hidden));
  if (!get('intake').hidden) get('intake-heading').focus();
});
for (const button of document.querySelectorAll('[data-open-example]')) button.addEventListener('click', (event) => work(event.currentTarget, () => api('/api/example', {}), {
  activate: true, loading: model?.sampleOnly ? 'Opening Harbor Home…' : 'Analyzing the sample packet…', after: () => get('review-heading').focus(),
}));
get('upload-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!pendingFiles.length || !get('synthetic').checked) return;
  const files = [...pendingFiles];
  work(get('analyze'), async () => api('/api/upload', { synthetic: get('synthetic').checked, files: await Promise.all(files.map(encodeFile)) }), {
    activate: true, loading: 'Reading and checking your packet…', after: () => {
      get('upload-form').reset();
      pendingFiles = [];
      renderPendingFiles();
      get('review-heading').focus();
    },
  });
});
get('packets').addEventListener('change', (event) => work(event.currentTarget, () => api(`/api/packets/${event.currentTarget.value}/open`, {})));
get('source-return').querySelector('button').addEventListener('click', () => {
  const task = sourceBack ?? get('task-list').querySelector('.task-card.selected h3');
  task?.focus({ preventScroll: true });
  task?.scrollIntoView({ block: 'start' });
});
for (const button of filters) button.addEventListener('click', () => { filter = button.dataset.filter; activeDocument = null; render(); });

const coordination = mountCoordination({
  get, element, makeButton, repaint: render,
  showEvidence(id, evidence, trigger, returnText) {
    const packet = model.active;
    const task = packet.tasks.find((entry) => entry.id === id);
    sourceBack = trigger;
    activeDocument = null;
    get('source-return').querySelector('button').textContent = returnText;
    renderSources(packet, task, evidence);
    get('evidence-region').focus({ preventScroll: true });
    get('evidence-region').scrollIntoView({ block: 'start' });
  },
  manageTask(id) {
    selectedId = id;
    coordination.selectView('tasks');
    const heading = get('task-list').querySelector(`[data-task="${id}"] h3`);
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: 'nearest' });
  },
});
get('copy-questions').addEventListener('click', async () => {
  const full = model.coordination.questions.map((issue) => [
    issue.question, issue.status, ...issue.reasons,
    ...issue.evidence.map((ref) => `“${ref.quote}” — ${ref.filename}, page ${ref.page}, line ${ref.line}`),
  ].join('\n')).join('\n\n');
  try {
    await navigator.clipboard.writeText(full);
    get('copy-questions-status').textContent = 'Questions copied.';
  } catch {
    const text = get('questions-copy-text');
    text.value = full;
    text.hidden = false;
    text.focus();
    text.select();
    get('copy-questions-status').textContent = 'Select and copy the questions below.';
  }
});
const exploration = mountExplore({ get, element, api, open: (trigger, id) => work(trigger, () => api('/api/scenarios', { id }), {
  activate: true, loading: 'Checking the fictional packet…', after: () => get('review-heading').focus(),
}) });
function route() {
  if (location.hash === '#main') return;
  if (!busy) message('');
  page = readPage();
  filter = 'all';
  activeDocument = null;
  render();
  const workspaceHeading = model?.active ? 'review-heading' : 'workspace-empty-title';
  const target = {
    home: 'intake-title', explore: 'explore-title', playground: 'explore-title', research: 'research-title',
    review: workspaceHeading, handoff: workspaceHeading,
  }[page];
  if (location.hash === '#upload' && !get('upload-panel').hidden) {
    get('intake-heading').focus();
    return;
  }
  if (target) {
    get(target).focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}
get('intake-title').tabIndex = -1;
window.addEventListener('hashchange', route);
render();
const openWorkspace = (trigger) => work(trigger, () => api('/api/workspace'), { loading: 'Opening the workspace…' });
get('retry-workspace').addEventListener('click', (event) => openWorkspace(event.currentTarget));
openWorkspace(null);
