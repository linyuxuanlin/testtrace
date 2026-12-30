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
export const number = (n) => (n == null ? '∅' : String(n));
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
    'Execution counts differ.': '两侧执行记录数不同。',
    'Unknown or unexecuted outcomes prevent comparison.': '存在未知或未执行的记录，无法比较。',
    'Status only. No measurements reported.': '仅报告状态，没有测量值。',
    'Measurement coverage incomplete or values unusable.': '部分测量值缺失或不可用。',
    'Units absent, mixed or different.': '单位缺失、混杂或不同。',
    'Low and high limits missing, invalid, inverted or inconsistent.': '上下限缺失、无效、顺序颠倒或不一致。',
    'Median difference outside finite range.': '中位数差超出可表示范围。',
    'Median arithmetic exceeds supported precision.': '中位数运算超出支持的精度范围。',
    'Ratio delta withheld. Compare observed counts with caution.': '不显示占比差。失效计数仅供核对。',
    'Field count does not match CSV header.': '字段数与 CSV 表头不符。',
    'Explicit test/status tokens incomplete or unsupported. No outcome inferred.': '测试项或状态缺失或不受支持，未推断结果。',
    'Cannot classify row as a test, message or comment.': '无法将此行识别为测试、消息或注释。',
    'Ambiguous or repeated structured field. No outcome inferred.': '字段含义不明确或重复，未推断结果。',
    'Malformed or repeated measurement field. Check the original line.': '测量字段格式错误或重复，请查看原文。',
    'Invalid result or unsupported decimal precision.': '测量值无效或十进制精度超出支持范围。',
    'Supported record has additional unparsed bytes.': '记录末尾含有未解析的额外字节。',
    'Unexpected FAR after file start.': '文件开头之后再次出现 FAR 记录。',
    'Trailing bytes shorter than an STDF header.': '文件末尾的字节不足以构成 STDF 记录头。',
    'Measurement missing or blank.': '测量值缺失或为空。',
    'The supplied unit is blank.': '提供的单位为空。',
    'The low limit is invalid.': '下限无效。',
    'The high limit is invalid.': '上限无效。',
    'The low limit is blank.': '下限为空。',
    'The high limit is blank.': '上限为空。',
    'Low limit exceeds high limit.': '下限大于上限。',
    'Nonfinite PTR result.': 'PTR 测量结果不是有限值。',
    'Nonfinite PTR low limit.': 'PTR 下限不是有限值。',
    'Nonfinite PTR high limit.': 'PTR 上限不是有限值。',
    'Run metadata differs or source incomplete.': '运行信息不同或数据不完整。',
    'Comparisons are descriptive, never acceptance decisions. Confirm same program revision, population, limits, test identity and setup before interpreting.':
      '对比仅描述观测结果。请核对程序版本、样本、限值、测试项和设置。',
    'Different source formats: no groups matched across format families.': '格式不同，无法跨格式匹配测试组。',
    'Incomplete coverage. Rows or records may be missing. All deltas withheld.':
      '解析可能遗漏记录，所有差值均已隐藏。',
    'Test-program identity is not fully available in both runs; match is based on supplied labels or record numbers only.':
      '程序信息不全，仅按测试名称或记录编号匹配。',
    'Parse diagnostics present; inspect them before drawing conclusions.': '存在解析诊断，请先核对。',
  };
  return t(
    note,
    labels[note] ?? (note.startsWith('Different ') ? note.split(' ')[1] + ' 不同，所有差值均已隐藏。' : note),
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
