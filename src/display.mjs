export const $ = (id) => document.getElementById(id);
export const t = (en, cn) => (globalThis.document?.documentElement.lang === 'zh-CN' ? cn : en);
export function make(tag, cls, value) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (value != null) el.textContent = value;
  return el;
}
export const locationOf = (s) =>
  !s
    ? '∅'
    : s.kind === 'byte'
      ? '0x' + s.offset.toString(16)
      : 'L' + s.line + (s.endLine > s.line ? '…' + s.endLine : '');
export const number = (n) => (n == null ? '∅' : String(Number(n.toPrecision(7))));
export const signed = (n) => (n == null ? '∅' : (n > 0 ? '+' : '') + number(n));
export const sideName = (k) => (k === 'a' ? t('A · Baseline', 'A · 基线') : t('B · Candidate', 'B · 候选'));
export const outcomeLabel = (outcome) =>
  ({
    pass: t('Pass', '通过'),
    fail: t('Fail', '失效'),
    unknown: t('Unknown', '未知'),
    not_executed: t('Not run', '未执行'),
  })[outcome] || outcome;
export const stateLabel = (state) =>
  ({
    matched: t('Matched', '已匹配'),
    identity_uncertain: t('Check identity', '核对测试标识'),
    run_context_uncertain: t('Check runs', '核对运行信息'),
    new_candidate: t('B only', '仅 B'),
    missing_candidate: t('A only', '仅 A'),
  })[state];
export const formatLabel = (format) =>
  ({ 'stdf-v4-subset': t('STDF v4 subset', 'STDF v4 子集'), text: t('Serial text', '串口文本'), csv: 'CSV' })[
    format
  ];
export const unknown = (g) => (g ? g.counts.unknown + g.counts.not_executed : 0);
export const explicit = (g) => g.counts.fail + g.counts.pass;
export const failFraction = (g) =>
  !g ? t('Absent', '缺失') : explicit(g) ? g.counts.fail + ' / ' + explicit(g) : t('No known', '无已知结果');
export const siteLabel = (head, site) =>
  t('Head ', '测试头 ') + (head ?? '∅') + t(' · Site ', ' · 站点 ') + (site ?? '∅');
export const limits = (low, high, unit) =>
  number(low) + ' … ' + number(high) + ' ' + (unit || t('(unit unknown)', '（单位未知）'));
export function comparisonNote(note) {
  const labels = {
    'Test group absent in one run; not a pass/fail change.': '一侧缺少该测试组，无法判断状态变化。',
    'Test labels differ or collide.': '测试名称不同或冲突。',
    'At least one test label is missing; numeric ID alone may not identify same test.':
      '至少一侧缺少测试名称，仅凭编号无法确认测试项。',
    'No usable numeric samples in one run.': '一侧无可用数值。',
    'Units absent, mixed or different.': '单位缺失、混杂或不同。',
    'Logged limits absent, mixed or different.': '限值缺失、混杂或不同。',
    'Different execution counts; compare denominators, not raw fail-count changes alone.':
      '记录数不同，请同时核对分母。',
    'Unknown/not-executed excluded from reported flag ratio.': '失效占比已排除未知和未执行记录。',
    'Reported ratio delta unavailable or identity uncertain.': '无法计算占比变化，或测试标识待核对。',
    'Run metadata differs or source incomplete.': '运行信息不同或数据不完整。',
    'Comparisons are descriptive, never acceptance decisions. Confirm same program revision, population, limits, test identity and setup before interpreting.':
      '对比仅描述观测结果。请核对程序版本、样本、限值、测试项和设置。',
    'Different source formats: no groups matched across format families.': '格式不同，无法跨格式匹配测试组。',
    'At least one parse was incomplete; missing groups may reflect truncation.':
      '存在扫描不完整的文件，缺失组可能由截断造成。',
    'Test-program identity is not fully available in both runs; match is based on supplied labels or record numbers only.':
      '程序信息不全，仅按测试名称或记录编号匹配。',
    'Parse diagnostics present; inspect them before drawing conclusions.': '存在解析诊断，请先核对。',
  };
  return t(
    note,
    labels[note] ?? (note.startsWith('Different ') ? note.split(' ')[1] + ' 不同，仅供探索性对比。' : note),
  );
}


// Known STDF V4 PTR RESULT R*4 occupies record-relative offsets 12..15,
// including the four-byte record header. Verify record type, bounds,
// FAR CPU byte order, and decoded float before marking; never guess.
export function ptrResultRange(bytes,test){
  const src=test?.source;
  if(test?.kind!=='PTR'||src?.kind!=='byte'||src.record!=='PTR'||!Number.isFinite(test.rawValue)||src.length<16||
     !Number.isInteger(src.offset)||src.offset<0||src.offset+src.length>bytes.length||
     bytes[2]!==0||bytes[3]!==10||bytes[5]!==4||![1,2].includes(bytes[4])||
     bytes[src.offset+2]!==15||bytes[src.offset+3]!==10)return null;
  const value=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getFloat32(src.offset+12,bytes[4]===2);
  return Object.is(value,test.rawValue)?[12,16]:null;
}
