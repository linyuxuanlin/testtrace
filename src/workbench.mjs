// Shared static markup for both Vite entry points. Only public fixtures are read here.
import { readFileSync } from 'node:fs';
import { analyze } from './core.mjs';

const paths = {
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 15v2',
  folder: 'M3 6V4h7l2 3h9v13H3V6 M3 10h18',
  upload: 'M12 16V3 M7 8l5-5 5 5 M4 15v5h16v-5',
  arrow: 'M4 12h16 M14 6l6 6-6 6',
  reset: 'M4 11a8 8 0 1 1 2 7 M4 5v6h6',
  play: 'M6 4l13 8-13 8z',
  pulse: 'M2 12h5l3-8 4 16 3-8h5',
  terminal: 'M4 6l6 6-6 6 M12 18h8',
  search: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0 M15 15l6 6',
  down: 'M12 3v12 M7 10l5 5 5-5 M4 17v4h16v-4',
  code: 'M8 6l-6 6 6 6 M16 6l6 6-6 6 M14 3l-4 18',
  cross: 'M5 5l14 14 M5 19L19 5',
  chip: 'M5 5h14v14H5z M9 9h6v6H9z M9 2v3m6 0V2M9 19v3m6 0v-3M2 9h3m0 6H2M19 9h3m0 6h-3',
  grid: 'M3 4h18v16H3z M3 10h18M3 15h18M10 4v16',
  target: 'M2 12h5m10 0h5M12 2v5m0 10v5M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M11 12h2',
};
const icon = (name) =>
  `<svg class="icon" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${paths[name]}"/></svg>`;

function examplePanel(t) {
  const runs = ['baseline.stdf', 'candidate.stdf', 'serial.log'].map((file) => {
    const name = 'demo-' + file;
    return analyze(readFileSync(new URL('../public/' + name, import.meta.url)), { name });
  });
  const names = [t('A · Baseline', 'A · 基线'), t('B · Candidate', 'B · 候选')];
  const labels = {
    pass: t('Pass', '通过'),
    fail: t('Fail', '失效'),
    unknown: t('Unknown', '未知'),
    not_executed: t('Not run', '未执行'),
  };
  const rows = runs
    .slice(0, 2)
    .map((run, i) => {
      const { counts } = run.summary;
      const cells = run.tests
        .map(
          (test, j) =>
            `<i class="${test.outcome}" title="#${j + 1} · ${test.key} · ${labels[test.outcome]}"></i>`,
        )
        .join('');
      return `<div class="track"><div><strong>${names[i]}</strong><span>${counts.fail} ${t('fail', '失效')} / ${counts.pass + counts.fail} ${t('known', '已知')}</span></div><div class="samples" aria-hidden="true">${cells}</div></div>`;
    })
    .join('');
  const counts = runs[1].summary.counts;
  return `<aside class="examples">
    <div class="section-title"><h2>${icon('pulse')}${t('Sample runs', '示例运行')}</h2><span class="tag">${t('Synthetic', '合成数据')}</span></div>
    <div class="demo-caption">STDF v4 · ${runs[1].testGroups.length} ${t('tests', '项测试')} · ${new Set(runs[1].tests.map((x) => x.site)).size} ${t('sites', '个站点')} · ${runs[1].anomalies.length} ${t('candidate events', '个候选事件')}</div>
    <div class="chart">${rows}</div>
    <div class="legend">${Object.entries(labels)
      .map(
        ([key, name]) =>
          `<span><i class="${key}"></i>${name}${counts[key] && key !== 'fail' ? ' ' + counts[key] : ''}</span>`,
      )
      .join('')}</div>
    <div class="demo-actions"><button id="sample">${icon('play')}${t('Compare STDF runs', '对比 STDF 示例')}</button><button id="serial" title="${runs[2].anomalies.length} ${t('events', '个事件')}">${icon('terminal')}${t('Serial demo', '串口示例')}</button></div>
  </aside>`;
}

export function workbench(zh) {
  const t = (en, cn) => (zh ? cn : en),
    home = t('/', '/zh'),
    doc = (name) => '/' + name + t('', '-zh');
  const input = (k, title) => `<div class="run-card" id="run-${k}">
    <div class="run-heading"><span class="key">${k.toUpperCase()}</span><strong>${title}</strong><small>${k === 'a' ? t('Required', '必选') : t('Optional', '可选')}</small></div>
    <label class="drop" for="file-${k}">${icon('upload')}<strong id="name-${k}">${t('Choose file', '选择文件')}</strong><span id="size-${k}">${t('or drop it here', '或拖放到此处')}</span>
    <input id="file-${k}" type="file" class="sr" aria-label="${title}" accept=".stdf,.std,.csv,.txt,.log"></label>
    <div class="file-options"><label for="format-${k}">${t('Format', '格式')}</label><select aria-label="${title} ${t('format', '格式')}" id="format-${k}"><option value="auto">${t('Auto-detect', '自动识别')}</option><option value="stdf">STDF</option><option value="csv">CSV</option><option value="text">${t('Text', '文本')}</option></select>
    <button class="plain" id="remove-${k}" aria-label="${t('Remove', '移除')} ${title}" hidden>${icon('cross')}</button></div>
  </div>`;
  const views = {
    compare: t('Compare', '对比'),
    anomalies: t('Anomalies', '异常'),
    tests: t('Tests', '测试项'),
    parts: t('Devices', '器件'),
    index: t('Index', '索引'),
    diagnostics: t('Diagnostics', '诊断'),
  };
  const formats = [
    [
      'chip',
      t('STDF v4 subset', 'STDF v4 子集'),
      '.stdf .std',
      t('FAR, PIR, PRR, PTR, DTR and partial MIR / FTR', 'FAR、PIR、PRR、PTR、DTR 及部分 MIR 和 FTR'),
      t('Byte offset + hex', '字节偏移与十六进制'),
      'stdf',
    ],
    [
      'grid',
      'CSV',
      '.csv',
      t('Test and status columns or explicit severity', '测试项与状态列，或明确的严重级别列'),
      t('Row + source lines', '数据行与原文行号'),
      'text',
    ],
    [
      'terminal',
      t('Serial text', '串口文本'),
      '.log .txt',
      t('Structured key-value pairs and severity markers', '结构化键值对和严重级别标记'),
      t('Line + raw text', '行号与原始文本'),
      'text',
    ],
  ];
  return `
  <a class="skip" href="#work">${t('Skip to workspace', '跳至工作台')}</a>
  <header class="top"><div class="wrap header">
    <a class="brand" href="${home}"><img src="/icon.svg" width="31" height="31" alt="">TestTrace</a>
    <nav aria-label="${t('Main', '主导航')}"><a aria-current="page" href="${home}">${t('Workbench', '工作台')}</a><a href="${doc('guide')}">${t('Guide', '指南')}</a><a href="${doc('formats')}">${t('Formats', '格式')}</a></nav>
    <div class="utilities"><a href="${doc('privacy')}">${icon('lock')}${t('Local only', '仅限本地')}</a><a class="locale" href="${t('/zh', '/')}">${t('中文', 'English')}</a><a class="repo" href="https://github.com/linyuxuanlin/testtrace">GitHub ↗</a></div>
  </div></header>
  <main class="wrap" id="work" tabindex="-1">
    <div class="intro"><h1>${t('Failure analysis', '失效分析')}</h1><p>${t('Inspect one run or compare two. Trace failures to STDF v4 records, CSV rows or serial logs.', '分析单次测试或对比两次运行，追溯至 STDF v4 记录、CSV 行或串口日志原文。')}</p></div>
    <div class="setup">
      <section class="inputs panel">
        <div class="section-title"><h2>${icon('folder')}${t('Input files', '输入文件')}</h2><small>${t('25 MB per file', '每个文件上限 25 MB')}</small></div>
        <div class="runs">${input('a', t('Baseline', '基线'))}${input('b', t('Candidate', '候选'))}</div>
        <div class="actions"><button class="primary" id="analyze">${t('Analyze', '开始分析')}${icon('arrow')}</button><button id="reset" class="plain">${icon('reset')}${t('Reset', '重置')}</button><button id="cancel" hidden>${t('Cancel', '取消')}</button>
        <p id="status" role="status">${t('Files stay on this device.', '文件仅在本机处理。')}</p></div>
      </section>
      ${examplePanel(t)}
    </div>
    <section id="empty">
      <div class="section-title"><h2>${t('Input reference', '输入格式速查')}</h2><a href="${doc('guide')}#cli">${icon('code')} CLI &amp; MCP ↗</a></div>
      <div class="formats panel">${formats.map(([glyph, name, ext, support, source, anchor]) => `<a href="${doc('formats')}#${anchor}"><strong>${icon(glyph)}${name}</strong><code>${ext}</code><span>${support}</span><span>${source}</span>${icon('arrow')}</a>`).join('')}</div>
    </section>
    <section id="report" hidden aria-labelledby="report-title">
      <div class="report-head"><div><div class="report-heading"><h2 id="report-title" tabindex="-1"></h2><a href="#work">↑ ${t('Inputs', '输入文件')}</a></div><div id="report-context"></div></div>
        <div class="report-actions"><select id="active-run" aria-label="${t('Detail and export run', '详情与导出运行')}"><option value="a">A · ${t('Baseline', '基线')}</option><option value="b">B · ${t('Candidate', '候选')}</option></select>
        <button id="json">${icon('down')} JSON</button><button id="md" aria-label="${t('Download Markdown', '下载 Markdown')}">${icon('down')} MD</button><button class="primary" id="preview">${icon('code')} ${t('AI context', 'AI 上下文')}</button></div>
      </div>
      <div id="metrics" class="panel"></div><div id="coverage"></div>
      <div class="workspace">
        <section class="panel list">
          <div class="tabs" role="tablist" aria-label="${t('Evidence views', '证据视图')}">${Object.entries(
            views,
          )
            .map(
              ([id, label]) =>
                `<button role="tab" id="tab-${id}" data-view="${id}" aria-controls="results">${label}</button>`,
            )
            .join('')}</div>
          <div role="tabpanel" id="results">
            <div class="tools"><label>${icon('search')}<input id="filter" type="search" aria-label="${t('Filter rows', '筛选行')}" placeholder="${t('Filter rows…', '筛选记录…')}"></label>
              <select id="scope" aria-label="${t('Group by', '分组方式')}"><option value="test">${t('By test', '按测试项')}</option><option value="site">${t('Test × site', '测试项 × 站点')}</option></select>
              <select id="outcome" aria-label="${t('Status filter', '状态筛选')}"></select>
            </div>
            <div id="rows"></div>
            <div class="pager"><span id="row-count" role="status"></span><button id="prev">${t('Previous', '上一页')}</button><span id="pages"></span><button id="next">${t('Next', '下一页')}</button></div>
          </div>
        </section>
        <aside class="panel inspector" id="inspector" tabindex="-1">
          <div class="section-title"><h2>${icon('target')}${t('Source evidence', '原始证据')}</h2><button id="back">${t('Back to list', '返回列表')}</button></div>
          <div id="evidence"></div>
        </aside>
      </div>
      <details class="limits"><summary>${t('Run metadata, scan coverage and limitations', '运行信息、扫描范围与限制')}</summary><div id="limitations"></div></details>
    </section>
  </main>
  <footer class="wrap"><span>TestTrace · MIT</span><a href="${doc('privacy')}">${t('Privacy', '隐私')}</a><a href="/llms.txt">llms.txt</a><a href="/ai-tool.json">${t('Tool spec', '工具规范')}</a><a href="https://github.com/linyuxuanlin/testtrace">GitHub ↗</a></footer>
  <dialog id="context" aria-labelledby="context-title">
    <div class="section-title"><h2 id="context-title">${t('AI context preview', 'AI 上下文预览')}</h2><button id="close" aria-label="${t('Close', '关闭')}">${icon('cross')}</button></div>
    <p>${t('Review identifiers, values and source excerpts before sharing. Nothing is sent to an AI service. Filters do not affect exports.', '分享前请核对标识、数值和原文片段。工具不会调用 AI 服务，筛选条件不影响导出。')}</p>
    <div id="budget"></div><pre id="pack" tabindex="0"></pre>
    <div class="actions"><button id="copy" class="primary">${t('Copy context', '复制上下文')}</button><span id="copied" role="status"></span></div>
  </dialog>`;
}
