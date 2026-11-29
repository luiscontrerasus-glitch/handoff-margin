const status = {
  ready_for_review: 'Ready for review', needs_clarification: 'Needs clarification', cancelled: 'Cancelled',
  superseded: 'Superseded', rejected: 'Rejected', not_emitted: 'No task emitted', excluded: 'Excluded',
};
const systems = {
  rule_only: 'Original rules', complete: 'Original classifier', qwen_unverified: 'Qwen alone',
  qwen_verified: 'Qwen + original verifier', hybrid_verified: 'Original hybrid',
  frozen_rules: 'Original rules', frozen_classifier: 'Original classifier', frozen_qwen_alone: 'Qwen alone',
  frozen_qwen_verified: 'Qwen + original verifier', v2_rules: 'v2 rules', v2_hybrid: 'v2 + Qwen',
  v2_without_completeness: 'v2 without completeness checks', v3_rules: 'v3 context verification', v3_hybrid: 'v3 + Qwen',
};
const repo = 'https://github.com/luiscontrerasus-glitch/handoff-margin';
const count = ({ numerator, denominator }) => denominator ? `${numerator}/${denominator}` : '—';

export function mountExplore({ get, element, api, open }) {
  let metadataRequest;
  let playgroundStarted = false;
  let researchLoaded = false;
  const experiment = get('experiment');
  const option = get('experiment-option');
  const result = get('playground-result');
  const notice = get('playground-notice');
  const retryComparison = get('rerun-experiment');
  const exploreStatus = get('explore-status');
  const retryExplore = get('retry-explore');

  function link(label, path, className) {
    const a = element('a', label, className);
    a.href = path;
    return a;
  }

  function selectOptions(control, values) {
    control.replaceChildren(...values.map(({ id, label, title }) => Object.assign(element('option', label ?? title), { value: id })));
  }

  function flatDate(text) {
    if (!text || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
    return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(text));
  }

  function sourceLines(parent, documents, comparison) {
    for (const doc of documents) {
      const source = element('div', null, 'lab-source');
      source.append(element('h4', doc.filename));
      const lines = element('ol', null, 'lab-lines');
      const matching = comparison?.find(({ filename }) => filename === doc.filename);
      const unchanged = new Set(matching?.lines.map(({ text }) => text));
      for (const { line, text } of doc.lines) {
        const item = Object.assign(element('li'), { value: line });
        item.append(comparison && !unchanged.has(text) ? element('mark', text, 'experiment-change') : text);
        lines.append(item);
      }
      source.append(lines);
      parent.append(source);
    }
  }

  function experimentColumn(label, audit, variant, comparison) {
    const column = element('section', null, `experiment-column ${variant}`);
    column.append(element('h3', label));
    sourceLines(column, audit.documents, comparison);
    const reasonList = element('div', null, 'experiment-decisions');
    for (const task of audit.tasks) {
      const row = element('article');
      const context = audit.contextDecisions.find(({ taskId }) => taskId === task.id);
      row.append(element('p', status[task.status], `experiment-status ${task.status}`), element('h4', task.description));
      const facts = [flatDate(task.date), task.time, task.location].filter(Boolean).join(' · ');
      if (facts) row.append(element('p', facts, 'subtle'));
      for (const reason of context?.reasons ?? []) row.append(element('p', reason.message, 'experiment-reason'));
      const citations = element('details', null, 'lab-citations');
      citations.append(element('summary', 'Source evidence'));
      const evidence = [...new Map([...task.evidence, ...(context?.reasons.flatMap(({ evidence }) => evidence) ?? [])]
        .map((ref) => [`${ref.documentId}:${ref.page}:${ref.line}:${ref.start}:${ref.end}`, ref])).values()];
      for (const ref of evidence) {
        const quote = element('blockquote', ref.quote);
        quote.append(element('cite', `${audit.documents.find(({ id }) => id === ref.documentId)?.filename} · line ${ref.line}`));
        citations.append(quote);
      }
      row.append(citations);
      reasonList.append(row);
    }
    if (!audit.tasks.length) reasonList.append(element('p', 'The engine returned no tasks.'));
    for (const entry of audit.rejected) {
      const rejected = element('article');
      rejected.append(element('p', 'Rejected proposal', 'experiment-status rejected'), element('p', entry.code.replaceAll('_', ' ')));
      for (const span of entry.evidence) rejected.append(element('blockquote', span.quote));
      reasonList.append(rejected);
    }
    for (const finding of audit.findings.filter(({ taskIds }) => !taskIds.length)) reasonList.append(element('p', finding.message));
    column.append(reasonList);
    return column;
  }

  let change = 0;
  let running = false;
  async function run() {
    if (get('playground').hidden || get('explore-page').hidden) return;
    change += 1;
    if (running) return;
    retryComparison.hidden = true;
    running = true;
    try {
      while (true) {
        const request = change;
        notice.textContent = 'Checking both versions…';
        result.setAttribute('aria-busy', 'true');
        result.hidden = true;
        try {
          const comparison = await api('/api/playground', { experiment: experiment.value, option: option.value });
          if (request !== change) continue;
          const before = comparison.original.tasks.filter(({ status }) => status === 'ready_for_review').length;
          const after = comparison.modified.tasks.filter(({ status }) => status === 'ready_for_review').length;
          const summary = before === after ? `${after} ready for review in each version. Compare the source details below.`
            : `Ready for review: ${before} in the original, ${after} after the change.`;
          notice.textContent = comparison.expectation ? `${summary} ${comparison.expectation}` : summary;
          result.replaceChildren(
            experimentColumn('Original', comparison.original, 'original', comparison.modified.documents),
            experimentColumn('With your change', comparison.modified, 'modified', comparison.original.documents),
          );
          result.hidden = false;
        } catch (error) {
          if (request !== change) continue;
          notice.textContent = error.message;
          retryComparison.hidden = false;
        }
        break;
      }
    } finally {
      result.setAttribute('aria-busy', 'false');
      running = false;
    }
  }

  async function loadMetadata() {
    retryExplore.hidden = true;
    exploreStatus.textContent = 'Loading scenarios and experiments…';
    const data = await api('/api/explore');
    const library = get('scenario-list');
    for (const row of data.scenarios) {
      const item = element('article', null, 'scenario');
      const button = element('button', 'Open packet', 'button secondary scenario-action');
      button.type = 'button';
      button.setAttribute('aria-label', `Open ${row.title} packet`);
      button.addEventListener('click', () => open(button, row.id));
      item.append(element('span', row.tag, 'scenario-tag'), element('h3', row.title), element('p', row.summary), button);
      library.append(item);
    }
    selectOptions(experiment, data.experiments);
    experiment.value = 'destination';
    function setOptions() {
      selectOptions(option, data.experiments.find(({ id }) => id === experiment.value).options);
    }
    setOptions();
    experiment.addEventListener('change', () => { setOptions(); void run(); });
    option.addEventListener('change', run);
    retryComparison.addEventListener('click', run);
    exploreStatus.textContent = '';
    get('explore-controls').hidden = false;
  }

  async function loadExplore() {
    if (!metadataRequest) {
      metadataRequest = loadMetadata().catch((error) => {
        metadataRequest = undefined;
        exploreStatus.textContent = error.message;
        retryExplore.hidden = false;
      });
    }
    await metadataRequest;
    if (!get('explore-controls').hidden && !get('playground').hidden && !get('explore-page').hidden && !playgroundStarted) {
      playgroundStarted = true;
      void run();
    }
  }
  retryExplore.addEventListener('click', () => { void loadExplore(); });

  function comparison(system, caption) {
    const metric = element('div', null, 'research-metric');
    metric.append(element('span', caption), element('strong', count(system.retained)),
      element('small', 'eligible tasks retained'), element('small', `${system.incorrect.numerator} incorrect / ${system.incorrect.denominator} packets`));
    const meter = element('meter');
    meter.max = system.retained.denominator;
    meter.value = system.retained.numerator;
    meter.setAttribute('aria-label', `${caption}: ${count(system.retained)} eligible tasks retained`);
    metric.append(meter);
    return metric;
  }

  function renderResearch(data) {
    const [dev, held, , , , paired] = data.cohorts;
    const story = get('research-progression');
    for (const [title, description, comparisons] of [
      ['The first held-out test', 'Original rules and verifier. The held-out packets used source templates the system had not seen.', [
        [dev.systems[0], 'Development'], [held.systems[0], 'Original held-out'],
      ]],
      ['Context changed the result', 'Paired v2 and v3 comparison on a separate 18-packet synthetic cohort. v3 links fields, corrections and prerequisites across sources.', [
        [paired.systems.find(({ id }) => id === 'v2_rules'), 'v2'], [paired.systems.find(({ id }) => id === 'v3_rules'), 'v3'],
      ]],
    ]) {
      const block = element('article', null, 'research-story');
      const metrics = element('div', null, 'research-metrics');
      for (const [system, caption] of comparisons) metrics.append(comparison(system, caption));
      block.append(element('h2', title), element('p', description), metrics);
      story.append(block);
    }
    const picker = get('research-cohort');
    selectOptions(picker, data.cohorts);
    picker.value = paired.id;
    function renderMetrics() {
      const cohort = data.cohorts.find(({ id }) => id === picker.value);
      get('research-scope').textContent = `${cohort.packets} packets · ${cohort.scope}`;
      get('research-archive').href = `${repo}/tree/main/${cohort.path}`;
      const table = get('research-table');
      const head = table.createTHead();
      const row = head.insertRow();
      table.tBodies[0]?.remove();
      if (head.rows.length > 1) head.deleteRow(0);
      for (const label of ['System', 'Retained', 'Incorrect / packets', 'Blocked', 'Omitted', 'Valid spans', 'Supported spans']) {
        const cell = element('th', label);
        cell.scope = 'col';
        row.append(cell);
      }
      const body = table.createTBody();
      for (const system of cohort.systems) {
        const row = body.insertRow();
        const heading = element('th', systems[system.id] ?? system.id);
        heading.scope = 'row';
        row.append(heading, ...[system.retained, system.incorrect, system.blocked, system.omitted, system.citationValidity, system.citationSupport]
          .map((metric) => element('td', count(metric))));
      }
    }
    picker.addEventListener('change', renderMetrics);
    renderMetrics();

    const cases = get('research-case');
    selectOptions(cases, data.cases.map(({ packet, title }) => ({ id: packet, title })));
    function renderCase() {
      const entry = data.cases.find(({ packet }) => packet === cases.value);
      const target = get('research-example');
      target.replaceChildren(element('p', `${entry.packet} · ${systems[entry.system]}`, 'subtle'));
      const decisions = element('div', null, 'case-decisions');
      for (const [label, value] of [['Expected', entry.expected], ['Archived output', entry.actual]]) {
        const box = element('div');
        box.append(element('h3', label), element('strong', status[value.state] ?? value.state));
        for (const [key, title] of [['date', 'Date'], ['time', 'Time'], ['location', 'Location'], ['phone', 'Phone']]) {
          if (value[key]) box.append(element('p', `${title}: ${value[key]}`));
        }
        decisions.append(box);
      }
      const evidence = element('div', null, 'case-evidence');
      evidence.append(element('h3', 'Evidence in the label'));
      for (const ref of entry.sourceEvidence) {
        const quote = element('blockquote', ref.quote);
        quote.append(element('cite', `${ref.filename} · p. ${ref.page}, line ${ref.line}`));
        evidence.append(quote);
      }
      const docs = element('details', null, 'lab-citations');
      docs.append(element('summary', 'Read the fictional source documents'));
      sourceLines(docs, entry.documents);
      const cohort = data.cohorts.find(({ id }) => id === entry.cohort);
      target.append(decisions, element('p', entry.explanation, 'case-explanation'), evidence, docs,
        link('View the archived run', `${repo}/tree/main/${cohort.path}`, 'text-link'));
    }
    cases.addEventListener('change', renderCase);
    renderCase();
  }

  async function loadResearch() {
    if (researchLoaded) return;
    researchLoaded = true;
    try {
      renderResearch(await api('/research-data.json'));
      get('research-content').hidden = false;
      get('research-notice').hidden = true;
    } catch (error) {
      researchLoaded = false;
      get('research-notice').textContent = error.message;
    }
  }
  return { loadExplore, loadResearch };
}
