const stateLabels = { approved: 'Approved', assigned: 'Assigned', completed: 'Completed' };
const dateFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
const clockFormat = new Intl.DateTimeFormat('en-US', { timeStyle: 'short', timeZone: 'UTC' });
const renderDate = (date) => dateFormat.format(new Date(date));
const filterBy = (tasks, caregiver) => tasks.filter(({ assignee }) => caregiver === 'all' || (assignee ?? 'unassigned') === caregiver);

function timing(task) {
  if (task.deadline) return `Due ${renderDate(task.deadline)}`;
  if (!task.date) return 'Unscheduled';
  if (!task.time) return `${renderDate(task.date)} · Time not specified`;
  return `${renderDate(task.date)} · ${clockFormat.format(new Date(`${task.date}T${task.time}:00Z`))}`;
}

export function mountCoordination({ get, makeButton, element, repaint, showEvidence, manageTask }) {
  let view = 'tasks';
  let order = 'date';
  const picker = get('caregiver-filter');

  function selectView(value) {
    view = value;
    repaint();
  }

  for (const button of document.querySelectorAll('[data-coordination-view]')) {
    button.addEventListener('click', () => selectView(button.dataset.coordinationView));
  }
  picker.addEventListener('change', repaint);
  get('timeline-order').addEventListener('change', (event) => {
    order = event.currentTarget.value;
    repaint();
  });

  function reset() {
    view = 'tasks';
    order = 'date';
    picker.value = 'all';
    get('timeline-order').value = 'date';
  }

  function scope(mode) {
    return mode === 'review'
      ? view === 'questions' ? 'questions' : 'tasks'
      : view === 'timeline' ? 'timeline' : 'tasks';
  }

  function drawTimeline(model) {
    const list = get('timeline-list');
    list.replaceChildren();
    const matching = filterBy(model.coordination.tasks, picker.value);
    if (!matching.length) {
      list.append(element('p', 'No approved tasks in this view.', 'subtle'));
      return;
    }
    const groups = new Map();
    for (const item of matching) {
      const key = order === 'caregiver' ? item.assignee ?? 'Unassigned' : (!item.date && !item.deadline ? 'Unscheduled' : 'Dated tasks');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    for (const [key, tasks] of groups) {
      const group = element('section', null, 'timeline-group');
      const heading = element('h3', key);
      const rows = element('ol', null, 'timeline-rows');
      for (const task of tasks) {
        const li = element('li', null, 'timeline-item');
        const status = element('span', stateLabels[task.status], `timeline-state ${task.status}`);
        li.append(element('p', timing(task), 'timeline-date'), element('h4', task.description), status);
        const person = task.assignee ?? 'Unassigned';
        li.append(element('p', [person, task.location].filter(Boolean).join(' · '), 'subtle'));
        const buttons = element('div', null, 'coordination-actions');
        const inspect = makeButton('View evidence', 'evidence-button', () => showEvidence(task.id, task.evidence, inspect, 'Back to timeline'));
        inspect.setAttribute('aria-label', `View evidence for ${task.description}`);
        const manage = makeButton('Manage task', 'evidence-button', () => manageTask(task.id));
        manage.setAttribute('aria-label', `Manage task: ${task.description}`);
        buttons.append(inspect, manage);
        li.append(buttons);
        rows.append(li);
      }
      group.append(heading, rows);
      list.append(group);
    }
  }

  function drawQuestions(model) {
    const list = get('questions-list');
    list.replaceChildren();
    get('questions-copy-text').hidden = true;
    get('copy-questions-status').textContent = '';
    const questions = model.coordination.questions;
    get('copy-questions').hidden = !questions.length;
    if (!questions.length) list.append(element('p', 'No unresolved questions in this packet.', 'subtle'));
    for (const issue of questions) {
      const item = element('article', null, 'question-row');
      item.append(element('h3', issue.question), element('p', issue.status, 'question-state'));
      for (const reason of issue.reasons) item.append(element('p', reason, 'subtle'));
      for (const ref of issue.evidence) {
        const quote = element('blockquote', ref.quote);
        quote.append(element('cite', `${ref.filename} · p. ${ref.page}, line ${ref.line}`));
        item.append(quote);
      }
      if (issue.evidence.length) {
        const show = makeButton('View source passages', 'evidence-button', () => showEvidence(issue.taskId, issue.evidence, show, 'Back to question'));
        show.setAttribute('aria-label', `View source passages: ${issue.question}`);
        item.append(show);
      }
      list.append(item);
    }
  }

  function draw(model, mode) {
    const current = scope(mode);
    get('review-views').hidden = mode !== 'review';
    get('handoff-views').hidden = mode !== 'handoff';
    get('coordination-filters').hidden = mode !== 'handoff';
    get('timeline-order-label').hidden = current !== 'timeline';
    get('timeline-panel').hidden = current !== 'timeline';
    get('questions-panel').hidden = current !== 'questions';
    for (const button of document.querySelectorAll('[data-coordination-view]')) {
      button.setAttribute('aria-pressed', String(button.dataset.coordinationView === current));
    }
    get('print-link').href = `/api/packets/${model.active.id}/handoff`;
    const chosen = picker.value;
    const tasks = model.coordination.tasks;
    picker.replaceChildren(...[['all', 'Everyone'], ['unassigned', 'Unassigned'], ...model.caregivers.map((person) => [person, person])]
      .map(([id, name]) => Object.assign(element('option', name), { value: id })));
    picker.value = [...picker.options].some(({ value }) => value === chosen) ? chosen : 'all';
    const matching = filterBy(tasks, picker.value);
    const done = matching.filter(({ status }) => status === 'completed').length;
    get('caregiver-totals').textContent = `${matching.length - done} open · ${done} completed`;
    if (current === 'timeline') drawTimeline(model);
    if (current === 'questions') drawQuestions(model);
    return { current, visible: new Set(matching.map(({ id }) => id)) };
  }

  return { draw, reset, selectView };
}
