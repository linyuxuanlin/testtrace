import { originalEvidence } from './core.mjs';
import {ptrResultRange} from './display.mjs';
import { indexSource } from './rows.mjs';
import {
  t,
  $,
  make,
  locationOf,
  limits,
  signed,
  number,
  sideName,
  outcomeLabel,
  comparisonNote,
  siteLabel,
  failFraction,
  unknown,
} from './display.mjs';

function comparisonFacts(g, box) {
  const a = g.baseline,
    b = g.candidate;
  const table = make('table', 'facts');
  const line = (label, x, y, head = false) => {
    const tr = make('tr');
    tr.append(
      make('th', '', label),
      make(head ? 'th' : 'td', '', x ?? '∅'),
      make(head ? 'th' : 'td', '', y ?? '∅'),
    );
    table.append(tr);
  };
  line(t('Measure', '指标'), sideName('a'), sideName('b'), true);
  line(t('Fail / known', '失效 / 已知'), failFraction(a), failFraction(b));
  const other = (x) => (x ? x.counts.unknown + ' / ' + x.counts.not_executed : null);
  line(t('Unknown / not run', '未知 / 未执行'), other(a), other(b));
  const median = (x) =>
    x?.numeric.median != null ? number(x.numeric.median) + ' ' + x.numeric.units[0] : null;
  const bounds = (x) =>
    x?.numeric.limitPairs
      .map((pair) => limits(...pair, x.numeric.units.join('/') + (x.numeric.unitMissing ? ' ?' : '')))
      .join(', ') || null;
  const usable = (x) => x ? x.numeric.usableCount + ' / ' + x.total : null;
  line(t('Usable values / records', '可用值 / 记录数'), usable(a), usable(b));
  line(t('Median', '中位数'), median(a), median(b));
  line(t('Limits', '限值'), bounds(a), bounds(b));
  box.append(table);
  const ratio = g.reportedFailRatioDelta,
    delta = g.medianDelta;
  box.append(
    make(
      'p',
      'delta',
      t('Δ fail ratio ', '失效占比差 ') +
        (ratio == null ? '∅' : signed(ratio * 100) + ' pp') +
        t('  ·  Δ median ', '  ·  中位数差 ') +
        (delta == null ? '∅' : signed(delta) + ' ' + b.numeric.units[0]),
    ),
  );
  const issues = [
    g.reason,
    ...(g.numericReasons || []),
    ...(g.notes || []),
  ].filter(Boolean);
  if (issues.length) box.append(make('p', 'warning', issues.map(comparisonNote).join(' ')));
}
function references(view, raw, runs, active) {
  const r = runs[active];
  const tests = (k, group) =>
    group?.testIds.map((id) => {
      const test = runs[k].testById.get(id);
      return { k, src: test.source, test };
    }) || [];
  switch (view) {
    case 'compare':
      return [...tests('a', raw.baseline), ...tests('b', raw.candidate)];
    case 'tests':
      return tests(active, raw);
    case 'parts': {
      if (!raw.testIndices) return tests(active, raw);
      const refs = raw.testIndices.map((i) => ({ k: active, src: r.tests[i].source, test: r.tests[i] }));
      if (raw.start) refs.unshift({ k: active, src: raw.start });
      if (raw.end) refs.push({ k: active, src: raw.end, detail: outcomeLabel(raw.outcome) });
      return refs;
    }
    case 'anomalies':
      return raw.eventIds.map((id) => {
        const event = r.eventById.get(id);
        return {
          k: active,
          src: event.source,
          test: r.testById.get(event.testId),
          detail: event.partId || event.partAttempt,
        };
      });
    case 'index':
      return [{ k: active, src: indexSource(raw), test: r.testById.get(raw.testId) }];
    case 'diagnostics':
      return [{ k: active, src: raw.source }];
  }
}
function showRecord(el, ref, files) {
  const { src, k, test: q, detail } = ref;
  const byte = src.kind === 'byte',
    file = files[k];
  const loc = byte
    ? t('Byte ', '字节 ') + src.offset + ' (' + locationOf(src) + ')'
    : t('Line ', '行 ') + src.line + (src.endLine > src.line ? '…' + src.endLine : '');
  const source = make('div', 'source');
  source.append(make('strong', '', sideName(k)), make('span', '', file.name));
  el.replaceChildren(source);
  if (q) {
    const status = make('div', 'record');
    status.append(
      make('b', 'outcome ' + q.outcome, outcomeLabel(q.outcome)),
      make(
        'span',
        '',
        [q.partId, q.partAttempt, q.head != null || q.site != null ? siteLabel(q.head, q.site) : null]
          .filter(Boolean)
          .join(' · '),
      ),
    );
    el.append(status, make('div', 'test-name', [q.key, q.testName].filter(Boolean).join(' · ')));
    if (q.resultUsable || q.rawValue != null || q.low != null || q.high != null) {
      el.append(
        make(
          'p',
          q.resultUsable ? 'reading' : 'reading amber',
          (q.resultUsable ? t('Value ', '测量值 ') : t('Unusable · raw ', '不可用 · 原值 ')) +
            number(q.rawValue) +
            ' ' +
            (q.unit ?? '∅') +
            t('  ·  Limits ', '  ·  限值 ') +
            limits(q.low, q.high, q.unit),
        ),
      );
    }
    if (q.reasons.length) el.append(make('div', 'codes', q.reasons.join(' · ')));
  } else if (detail) el.append(make('p', '', detail));
  const prefix = byte ? (src.record || 'STDF') + ' · HEX' : src.record.toUpperCase();
  const available = byte ? Math.min(src.length, file.bytes.length - src.offset) : null;
  el.append(make('div', 'address', prefix + ' · ' + loc + (byte ? ' · ' + available + ' B' : '')));
  if (byte && available < src.length)
    el.append(make('p', 'warning', t('Truncated. Declared bytes ', '记录截断，声明字节数 ') + src.length));
  const pre = make('pre');
  pre.tabIndex = 0;
  try {
    // The local inspector retains whole indexed rows, even above the tool
    // limit. For a truncated STDF record show only the span identified above.
    const raw = byte
      ? available > 0 ? originalEvidence(file.bytes, { ...src, length: available }) : ''
      : src.raw;
    const range=byte && q?.source?.offset===src.offset?ptrResultRange(file.bytes,q):null;
    if(range&&raw){
      const groups=raw.split(' ');
      const [a,b]=range;
      pre.append(groups.slice(0,a).join(' ')+' ',make('mark','',groups.slice(a,b).join(' ')),groups.length>b?' '+groups.slice(b).join(' '):'');
      el.append(make('p','result-span-note',t('PTR RESULT bytes ','PTR RESULT 字节 ')+(src.offset+a)+'–'+(src.offset+b-1)+' · '+t('highlighted raw value','高亮原始测量值')));
    }else pre.textContent=raw||t('No source content at this position.', '该位置没有原文。');
  } catch (error) {
    pre.textContent = error.message;
  }
  el.append(pre);
}

export function inspect(row, view, runs, active, files) {
  const box = $('evidence');
  if (!row) {
    box.replaceChildren(make('p', 'blank', t('No selected record.', '未选择记录。')));
    return;
  }
  const g = row.raw;
  box.replaceChildren(
    make('h3', '', row.title),
    make('p', 'subtitle', [row.sub, row.state].filter(Boolean).join(' · ')),
  );
  if (view === 'compare') comparisonFacts(g, box);
  if (view === 'tests') {
    box.append(
      make(
        'p',
        '',
        t('Fail / known ', '失效 / 已知 ') +
          failFraction(g) +
          t(' · Unknown or not run ', ' · 未知或未执行 ') +
          unknown(g) +
          t(' · Usable values ', ' · 可用值 ') +
          g.numeric.usableCount + ' / ' + g.total +
          t(' · Median ', ' · 中位数 ') +
          number(g.numeric.median) +
          ' ' +
          g.numeric.units.join('/'),
      ),
    );
  }
  const refs = references(view, g, runs, active);
  box.append(make('h4', '', t('Evidence references', '证据位置') + ' · ' + refs.length));
  if (!refs.length) return;
  const nav = make('div', 'ref-list'),
    position = make('span'),
    record = make('div', 'record-body');
  record.setAttribute('aria-live', 'polite');
  const button = (text, label, act) => {
    const el = make('button', '', text);
    el.setAttribute('aria-label', label);
    el.title = label;
    el.onclick = act;
    nav.append(el);
    return el;
  };
  const preferred = (k) => {
    const fail = refs.findIndex((ref) => ref.k === k && ref.test?.outcome === 'fail');
    return fail >= 0 ? fail : refs.findIndex((ref) => ref.k === k);
  };
  const switches = [];
  let i = 0;
  if (view === 'compare') {
    for (const k of ['a', 'b']) {
      const start = preferred(k);
      const btn = button(k.toUpperCase(), sideName(k), () => show(start));
      btn.disabled = start < 0;
      switches.push({ k, btn });
    }
  }
  const first = button('«', t('First reference', '第一条证据'), () => show(0));
  const prev = button('‹', t('Previous reference', '上一条证据'), () => show(i - 1));
  nav.append(position);
  const next = button('›', t('Next reference', '下一条证据'), () => show(i + 1));
  const last = button('»', t('Last reference', '最后一条证据'), () => show(refs.length - 1));
  function show(index) {
    i = index;
    first.disabled = prev.disabled = i === 0;
    last.disabled = next.disabled = i === refs.length - 1;
    position.textContent = i + 1 + ' / ' + refs.length;
    for (const { k, btn } of switches) btn.setAttribute('aria-pressed', String(k === refs[i].k));
    showRecord(record, refs[i], files);
  }
  box.append(nav, record);
  show(['compare', 'tests', 'parts'].includes(view) ? Math.max(0, preferred(active)) : 0);
}
