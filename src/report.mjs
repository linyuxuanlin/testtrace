import { contextPack, comparisonContext, markdown } from './core.mjs';
import { t, $, make, sideName, formatLabel, outcomeLabel, comparisonNote } from './display.mjs';
import { rowsFor, columns, filters } from './rows.mjs';
import { inspect } from './inspector.mjs';

const PAGE = 20;
const tabs = [...document.querySelectorAll('[data-view]')];
let data,
  files,
  runs,
  active,
  view,
  page,
  rows = [],
  selected;

export function clearReport() {
  data = files = runs = selected = null;
  rows = [];
  $('report').hidden = true;
  $('empty').hidden = false;
  $('filter').value = '';
  $('scope').value = 'test';
  document.querySelector('.limits').open = false;
  if ($('context').open) $('context').close();
  for (const id of [
    'rows',
    'evidence',
    'metrics',
    'coverage',
    'report-context',
    'limitations',
    'pack',
    'budget',
    'copied',
  ])
    $(id).replaceChildren();
}
export function showReport(result, inputs) {
  data = result;
  files = inputs;
  runs = {};
  for (const [key, r] of [
    ['a', data.baseline],
    ['b', data.candidate],
  ]) {
    if (r)
      runs[key] = {
        ...r,
        testById: new Map(r.tests.map((q) => [q.id, q])),
        eventById: new Map(r.anomalies.map((a) => [a.id, a])),
      };
  }
  active = data.candidate ? 'b' : 'a';
  $('active-run').hidden = !data.candidate;
  $('active-run').value = active;
  $('tab-compare').hidden = !data.candidate;
  $('report').hidden = false;
  $('empty').hidden = true;
  changeView(
    data.comparison
      ? 'compare'
      : runs.a.anomalies.length
        ? 'anomalies'
        : runs.a.diagnostics.length
          ? 'diagnostics'
          : runs.a.tests.length
            ? 'tests'
            : 'index',
  );
}
function renderOverview() {
  const comparing = view === 'compare';
  $('report-title').textContent = comparing ? t('Run comparison', '运行对比') : t('Run evidence', '运行证据');
  const r = runs[active],
    keys = Object.keys(runs);
  const demos = keys.filter((k) => files[k].demo);
  const context = $('report-context');
  context.replaceChildren();
  if (demos.length)
    context.append(
      make(
        'span',
        'tag',
        t('Synthetic', '合成数据') + (demos.length !== keys.length ? ' ' + demos.join().toUpperCase() : ''),
      ),
    );
  context.append(make('span', '', sideName(active) + ' · ' + r.name + ' · ' + formatLabel(r.format)));
  $('metrics').replaceChildren();
  $('limitations').replaceChildren();
  const alerts = [];
  for (const k of keys) {
    const run = runs[k],
      s = run.summary,
      m = run.metadata;
    const row = make('div', 'run-summary' + (active === k ? ' current' : ''));
    const name = make('div', 'run-title'),
      label = make('div');
    label.append(make('strong', '', sideName(k)), make('div', 'filename', run.name));
    label.title = run.name;
    name.append(label);
    const distribution = make('div', 'distribution');
    for (const [outcome, count] of Object.entries(s.counts)) {
      if (count) {
        const bar = make('i', outcome);
        bar.style.flexGrow = count;
        bar.title = outcomeLabel(outcome) + ' ' + count;
        distribution.append(bar);
      }
    }
    name.append(distribution);
    row.append(name);
    function metric(title, value, cls = '') {
      const el = make('div', 'measure ' + cls);
      el.append(make('span', '', title), make('strong', '', value));
      row.append(el);
    }
    metric(t('Test records', '测试记录'), s.tests);
    for (const [key, n] of Object.entries(s.counts))
      metric(outcomeLabel(key), n, n && key === 'fail' ? 'red' : '');
    metric(t('Anomaly events', '异常事件'), s.anomalyEvents, 'derived derived-events');
    row.lastChild.append(make('small', 'event-note', t('Multiple per attempt', '一次尝试可多条')));
    metric(t('Diagnostics', '解析诊断'), s.diagnostics, 'derived ' + (s.diagnostics ? 'amber' : ''));
    $('metrics').append(row);
    const undecoded = Object.entries(run.undecoded)
      .map(([key, n]) => key + ' × ' + n)
      .join(', ');
    const scan = run.complete ? t('Supported records scanned', '已扫描支持的记录') : t('Incomplete coverage', '解析不完整');
    const meta = [
      sideName(k),
      formatLabel(run.format),
      m.jobName,
      m.jobRevision,
      m.partType,
      m.lotId,
      m.byteOrder,
      scan,
      t('Indexed ', '已索引 ') + s.records,
      t('Attempts ', '器件尝试 ') + s.partAttempts,
      t('Unassociated tests ', '未关联测试 ') + s.unassociatedTests,
      undecoded && t('Uninterpreted ', '未解释 ') + undecoded,
    ];
    $('limitations').append(make('p', '', meta.filter(Boolean).join(' · ')));
    if (!run.complete || s.diagnostics)
      alerts.push(k.toUpperCase() + ' · ' + scan + t(' · Diagnostics ', ' · 解析诊断 ') + s.diagnostics);
  }
  // Narrow workbenches read A/B in one compact matrix; no derived rate is
  // substituted for raw test-record and event counts.
  if(keys.length===2){
    const table=make('table','mobile-matrix');
    table.setAttribute('aria-label',t('Run summary comparison','运行摘要对比'));
    const head=make('tr');
    head.append(make('th','',t('Record outcomes','测试记录结果')));
    for(const k of keys){
      const th=make('th',active===k?'current':'',sideName(k));
      th.scope='col';th.title=runs[k].name;
      th.append(make('small','filename',runs[k].name));
      head.append(th);
    }
    const thead=make('thead');thead.append(head);table.append(thead);
    const body=make('tbody');table.append(body);
    const defs=[
      [t('Test records','测试记录'),s=>s.tests,''],
      ...['pass','fail','unknown','not_executed'].map(k=>[outcomeLabel(k),s=>s.counts[k],k]),
      [t('Anomaly events','异常事件'),s=>s.anomalyEvents,'derived-events'],
      [t('Diagnostics','解析诊断'),s=>s.diagnostics,'derived'],
    ];
    for(const [name,val,cls] of defs){
      const tr=make('tr',cls);
      const label=make('th','',name);label.scope='row';tr.append(label);
      if(cls==='derived-events')label.append(make('small','event-note',t('Multiple per attempt','一次尝试可多条')));
      for(const k of keys){const v=val(runs[k].summary);tr.append(make('td',cls==='fail'&&v?'red':'',v));}
      body.append(tr);
    }
    $('metrics').append(table);
  }
  const limitations = t(r.limitations, [
    'STDF v4 仅解析 FAR、PIR、PRR、PTR、DTR 和部分 MIR、FTR。其他记录保留索引。',
    '报告标志与数值差异仅供复核。重测单独计数，不推断根因、良率或器件验收结论。',
    'CSV 与文本中有无法分类的行时，解析标为不完整。计数仅涵盖已识别的记录。',
    '仅在所有测量值可用、单位一致且上下限有效并一致时显示中位数。不进行单位转换或显著性推断。',
    '请另存原始文件，以便按偏移或行号核对。',
  ]);
  for (const text of limitations) $('limitations').append(make('p', '', text));
  const coverage = $('coverage');
  coverage.replaceChildren();
  if (!comparing && keys.some(k => !runs[k].complete))
    alerts.push(t('Counts cover recognized records only.', '仅统计已识别记录。'));
  if (data.comparison) {
    for (const [i, note] of data.comparison.notes.entries()) {
      $('limitations').append(make('p', '', comparisonNote(note)));
      if (i && comparing) alerts.push(comparisonNote(note));
    }
    const counts = data.comparison.counts;
    if (comparing && data.comparison.tests.length)
      coverage.append(make('span', '',
        t('Comparable test groups · ratio ', '可比测试组 · 占比 ') + counts.ratioComparable +
        t(' · median ', ' · 中位数 ') + counts.numericComparable +
        t(' · total ', ' · 总数 ') + data.comparison.tests.length,
      ));
    if (comparing && (counts.uncertain || counts.new || counts.missing)) {
      alerts.push(
        t('Test groups pending review ', '待核对的测试组 ') +
          counts.uncertain +
          t(' · A only ', ' · 仅 A ') +
          counts.missing +
          t(' · B only ', ' · 仅 B ') +
          counts.new,
      );
    }
  }
  if (alerts.length) coverage.append(make('div', 'warning', alerts.join(' · ')));
  coverage.append(
    make(
      'span',
      '',
      (comparing ? t('Δ observed = B − A reported fail counts only. ', '观测差仅为 B 与 A 报告的失效次数之差。') : '') +
        t(
          'Known = pass + fail. One attempt may produce multiple events. ∅ = unavailable.',
          '已知结果为通过与失效之和。一次尝试可产生多个事件。∅ 表示无可用数据。',
        ),
    ),
  );
  coverage.append(
    make(
      'span',
      '',
      t('MD and AI use ', 'MD 和 AI 使用 ') +
        active.toUpperCase() +
        (data.comparison ? t(' + comparison', ' 和对比结果') : '') +
        t(' · JSON includes all runs', ' · JSON 包含全部运行'),
    ),
  );
}
function changeView(name) {
  view = name;
  for (const btn of tabs) {
    const on = btn.dataset.view === name;
    btn.setAttribute('aria-selected', String(on));
    btn.tabIndex = on ? 0 : -1;
  }
  $('results').setAttribute('aria-labelledby', 'tab-' + name);
  $('scope').hidden = !['tests', 'compare'].includes(view);
  $('filter').value = '';
  const options = filters(view);
  $('outcome').replaceChildren(...options.map(([value, label]) => new Option(label, value)));
  $('outcome').hidden = options.length === 1;
  renderOverview();
  rebuild();
}
function rebuild() {
  rows = rowsFor(view, runs[active], data.comparison, $('scope').value === 'site');
  renderRows(0);
}
function renderRows(index) {
  const filter = $('filter').value.trim().toLowerCase(),
    state = $('outcome').value;
  const list = rows.filter(
    (row) =>
      (state === 'all' || row[state]) &&
      (!filter ||
        [row.title, row.sub, row.state, row.search, ...row.cells.map((c) => c.text)].some(
          (x) => x != null && String(x).toLowerCase().includes(filter),
        )),
  );
  const count = Math.max(1, Math.ceil(list.length / PAGE));
  page = Math.min(count - 1, Math.max(0, index));
  $('row-count').textContent = list.length + ' ' + t('rows', '行');
  $('pages').textContent = page + 1 + ' / ' + count;
  $('prev').disabled = page === 0;
  $('next').disabled = page === count - 1;
  const root = $('rows'),
    head = make('div', 'row-head');
  root.dataset.viewName = view;
  const labels = columns(view);
  head.append(...labels.map((x) => make('span', '', x)));
  root.replaceChildren(head);
  const visible = list.slice(page * PAGE, (page + 1) * PAGE);
  function select(btn, row, scroll) {
    selected?.setAttribute('aria-pressed', 'false');
    selected = btn;
    btn?.setAttribute('aria-pressed', 'true');
    $('back').hidden = !row;
    $('inspector').scrollTop = 0;
    inspect(row, view, runs, active, files);
    if (scroll && matchMedia('(max-width: 960px)').matches) {
      $('inspector').focus({ preventScroll: true });
      $('inspector').scrollIntoView({ block: 'start' });
    }
  }
  for (const [index, row] of visible.entries()) {
    const btn = make('button', 'table-row');
    btn.setAttribute('aria-pressed', 'false');
    btn.setAttribute('aria-controls', 'evidence');
    const main = make('span', 'item');
    main.append(make('strong', '', row.title));
    if (row.state) main.append(make('span', row.review ? 'flag warn' : 'flag', row.state));
    if (row.sub) main.append(make('span', 'sub', row.sub));
    btn.append(main);
    row.cells.forEach(({ text, tone }, i) => {
      const cell = make('span', 'cell ' + tone);
      cell.append(make('span', 'sr', labels[i + 1] + ' '), String(text));
      btn.append(cell);
    });
    btn.onclick = () => select(btn, row, true);
    btn.onkeydown = (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const next = e.key === 'ArrowDown' ? btn.nextElementSibling : btn.previousElementSibling;
      if (next?.classList.contains('table-row')) {
        next.focus();
        select(next, visible[index + (e.key === 'ArrowDown' ? 1 : -1)], false);
      }
    };
    root.append(btn);
  }
  if (!visible.length)
    root.append(
      make(
        'p',
        'blank',
        filter || state !== 'all'
          ? t('No matches. Clear the filters to see all rows.', '没有匹配项，请清除筛选条件。')
          : t('No entries in this view.', '此视图没有记录。'),
      ),
    );
  select(root.querySelector('.table-row'), visible[0], false);
}
$('back').onclick = () => {
  selected?.focus();
  selected?.scrollIntoView({ block: 'center' });
};
$('active-run').onchange = () => {
  active = $('active-run').value;
  changeView(view);
};
for (const btn of tabs) {
  btn.onclick = () => changeView(btn.dataset.view);
  btn.onkeydown = (e) => {
    const visible = tabs.filter((el) => !el.hidden),
      n = visible.length,
      i = visible.indexOf(btn);
    const target = { ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 }[e.key];
    if (target === undefined) return;
    e.preventDefault();
    visible[target].focus();
    visible[target].click();
  };
}
$('scope').onchange = rebuild;
$('filter').oninput = $('outcome').onchange = () => renderRows(0);
function movePage(delta) {
  renderRows(page + delta);
  selected?.focus({ preventScroll: true });
  $('results').scrollIntoView({ block: 'start' });
}
$('prev').onclick = () => movePage(-1);
$('next').onclick = () => movePage(1);

function save(text, name, type) {
  const a = make('a'),
    url = URL.createObjectURL(new Blob([text], { type }));
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
$('json').onclick = () => {
  if (data) save(JSON.stringify(data, null, 2), 'testtrace-report.json', 'application/json');
};
$('md').onclick = () => {
  if (data) save(markdown(runs[active], data.comparison, data.comparison && active), 'testtrace-report.md', 'text/markdown');
};
$('preview').onclick = () => {
  const r = runs[active],
    body = contextPack(r, { side: data.comparison && active }),
    comparison = comparisonContext(data.comparison);
  const budget = $('budget');
  budget.replaceChildren();
  const range = (title, shown, total) => {
    const omitted = shown < total ? t(' · Omitted ', ' · 省略 ') + (shown + 1) + '…' + total : '';
    budget.append(make('div', '', title + '  ' + shown + ' / ' + total + omitted));
  };
  const shown = (text) => Number(text.match(/^Displayed (\d+) of /m)?.[1] ?? 0);
  range(active.toUpperCase() + t(' anomaly groups', ' 异常组'), shown(body), r.anomalyGroups.length);
  range(
    t('Diagnostics', '诊断'),
    body
      .split('## Parse diagnostics (budget-limited)\n')
      .at(-1)
      .split('\n')
      .filter((s) => s.startsWith('- ')).length,
    r.diagnostics.length,
  );
  if (comparison) range(t('Comparisons', '对比组'), shown(comparison), data.comparison.tests.length);
  $('pack').textContent = body + comparison;
  $('copied').textContent = '';
  $('context').showModal();
  $('pack').scrollTop = 0;
};
$('close').onclick = () => $('context').close();
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('pack').textContent);
    $('copied').textContent = t('Copied to clipboard.', '已复制到剪贴板。');
  } catch {
    $('copied').textContent = t(
      'Clipboard unavailable. Select the preview to copy.',
      '剪贴板不可用，请选择预览文字进行复制。',
    );
  }
};
