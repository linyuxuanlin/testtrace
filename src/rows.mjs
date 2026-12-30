import {
  t,
  unknown,
  siteLabel,
  locationOf,
  stateLabel,
  signed,
  failFraction,
  comparisonNote,
  outcomeLabel,
} from './display.mjs';

export function columns(view) {
  const first = t('First', '首次'),
    fail = t('Test fails', '测试失效');
  return {
    compare: [
      t('Test / match', '测试项 / 匹配'),
      t('A fail / known', 'A 失效 / 已知'),
      t('B fail / known', 'B 失效 / 已知'),
      t('Δ observed', '观测差'),
    ],
    tests: [
      t('Test item', '测试项'),
      t('Fail / known', '失效 / 已知'),
      t('Records', '记录数'),
      t('First fail', '首次失效'),
    ],
    parts: [t('Device / attempt', '器件 / 尝试'), fail, t('Tests', '测试'), first],
    anomalies: [t('Event / source', '事件 / 来源'), t('Count', '次数'), first, t('Last', '末次')],
    index: [
      t('Record / decode', '记录 / 解析'),
      t('Index', '索引'),
      t('Location', '位置'),
      t('Length', '长度'),
    ],
    diagnostics: [t('Diagnostic', '诊断'), t('Location', '位置')],
  }[view];
}
export function filters(view) {
  const options = [['all', t('All states', '全部状态')]];
  if (view === 'index') options.push(['partial', t('Partial / unread', '部分或未解析')]);
  else if (view !== 'diagnostics') {
    options.push(
      ['fail', t('Reported fails', '报告失效')],
      ['unknown', t('Unknown / not run', '未知或未执行')],
    );
    if (view === 'compare') options.push(['review', t('Check comparison', '核对可比性')]);
  }
  return options;
}
const cell = (text, tone = '') => ({ text, tone });
const flagged = (n, value = n) => cell(value, n > 0 ? 'red' : '');
const decode = (g) =>
  g.truncated
    ? t('Truncated', '已截断')
    : g.decoded === true
      ? t('Decoded', '已解析')
      : g.decoded
        ? t('Partial', '部分解析')
        : t('Uninterpreted', '未解释');
export const indexSource = (g) =>
  g.kind ? g : { kind: 'byte', offset: g.offset, length: g.length, record: g.type, index: g.index };

export function rowsFor(view, run, comparison, site) {
  const suffix = (g) => (site ? ' · ' + siteLabel(g.heads[0], g.sites[0]) : '');
  switch (view) {
    case 'compare':
      return (site ? comparison.sites : comparison.tests).map((g) => {
        const a = g.baseline,
          b = g.candidate,
          group = b || a,
          ok = g.state === 'matched';
        const label = [...new Set([...(a?.testNames || []), ...(b?.testNames || [])])].join(' / ');
        let state = stateLabel(g.state);
        if (ok && !g.numericComparable)
          state = g.ratioComparable ? t('Ratio only', '仅占比') : t('Counts only', '仅计数');
        return {
          raw: g,
          title: group.testKey,
          sub: label + suffix(group),
          state,
          review: !g.numericComparable,
          fail: a?.counts.fail || b?.counts.fail,
          unknown: unknown(a) + unknown(b),
          cells: [
            flagged(a?.counts.fail, failFraction(a)),
            flagged(b?.counts.fail, failFraction(b)),
            g.reportedFailDelta != null ? flagged(g.reportedFailDelta, signed(g.reportedFailDelta)) : cell('∅', 'amber'),
          ],
        };
      });
    case 'tests':
      return (site ? run.siteGroups : run.testGroups).map((g) => ({
        raw: g,
        title: g.testKey,
        sub: (g.testNames.join(' / ') || t('No label', '无名称')) + suffix(g),
        fail: g.counts.fail,
        unknown: unknown(g),
        cells: [flagged(g.counts.fail, failFraction(g)), cell(g.total), cell(locationOf(g.firstFail))],
      }));
    case 'parts':
      return (run.parts.length ? run.parts : run.deviceGroups).map((g) => {
        const tests = g.testIndices
          ? g.testIndices.map((i) => run.tests[i])
          : g.testIds.map((id) => run.testById.get(id));
        const fail = tests.filter((q) => q?.outcome === 'fail').length;
        const sub = g.testIndices
          ? [
              g.id,
              outcomeLabel(g.outcome),
              siteLabel(g.head, g.site),
              !g.complete && t('Incomplete', '不完整'),
              g.abnormal && t('Abnormal', '异常结束'),
            ]
              .filter(Boolean)
              .join(' · ')
          : t('Grouped by device ID', '按器件编号归组');
        return {
          raw: g,
          title: g.partId || g.id,
          sub,
          fail: fail || g.outcome === 'fail',
          unknown:
            g.outcome === 'unknown' || tests.some((q) => ['unknown', 'not_executed'].includes(q?.outcome)),
          cells: [flagged(fail), cell(tests.length), cell(locationOf(g.start || g.end || g.first))],
        };
      });
    case 'anomalies':
      return run.anomalyGroups.map((g) => {
        const fail = ['test_fail', 'part_fail'].includes(g.code);
        const unknown = ['unknown_outcome', 'part_unknown', 'not_executed'].includes(g.code);
        return {
          raw: g,
          title: g.code,
          sub: [g.testKey, g.head != null || g.site != null ? siteLabel(g.head, g.site) : null]
            .filter(Boolean)
            .join(' · '),
          search: g.devices.join(' '),
          fail,
          unknown,
          cells: [
            cell(g.count, fail ? 'red' : unknown ? 'neutral' : 'amber'),
            cell(locationOf(g.first)),
            cell(locationOf(g.last)),
          ],
        };
      });
    case 'index':
      return run.index.map((g) => ({
        raw: g,
        title: g.type || g.record,
        sub: decode(g),
        partial: g.decoded !== true,
        cells: [
          cell(g.index),
          cell(locationOf(indexSource(g))),
          cell(g.length != null ? g.length + ' B' : g.charLength + t(' ch', ' 字符')),
        ],
      }));
    case 'diagnostics':
      return run.diagnostics.map((g) => ({
        raw: g,
        title: g.code,
        sub: comparisonNote(g.message),
        cells: [cell(locationOf(g.source), 'amber')],
      }));
  }
}
