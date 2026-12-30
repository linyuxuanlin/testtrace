import './style.css';
import { MAX_BYTES } from './stdf.mjs';
import { t, $ } from './display.mjs';
import { showReport, clearReport } from './report.mjs';

const files = { a: null, b: null };
let worker = null,
  busy = false;

function status(message, error = false) {
  $('status').textContent = message;
  $('status').classList.toggle('error', error);
}
function setBusy(value) {
  busy = value;
  for (const control of document.querySelectorAll('.setup button:not(#cancel), .setup input, .setup select'))
    control.disabled = value;
  $('cancel').hidden = !worker;
  $('work').setAttribute('aria-busy', String(value));
}
function renderFile(side) {
  const file = files[side];
  $('name-' + side).textContent = file?.name ?? t('Choose file', '选择文件');
  const size = file?.bytes.length;
  $('size-' + side).textContent = file
    ? [
        size < 1024 ? size + ' B' : Math.ceil(size / 1024) + ' KB',
        file.demo ? t('Synthetic', '合成数据') : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : t('or drop it here', '或拖放到此处');
  $('run-' + side).classList.toggle('filled', !!file);
  $('remove-' + side).hidden = !file;
}
function invalidate() {
  clearReport();
  status(files.a ? t('Ready to analyze.', '可以开始分析。') : t('Choose a file for A.', '请为 A 选择文件。'));
}
async function setFile(side, file) {
  if (!file || busy) return;
  clearReport();
  files[side] = null;
  renderFile(side);
  setBusy(true);
  status(t('Reading file…', '正在读取…'));
  try {
    if (file.size > MAX_BYTES) throw Error(t('File exceeds 25 MB.', '文件超过 25 MB。'));
    if (!file.size) throw Error(t('Empty file.', '文件为空。'));
    files[side] = { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
    renderFile(side);
    invalidate();
  } catch (error) {
    status(error.message, true);
  } finally {
    setBusy(false);
  }
}

for (const side of ['a', 'b']) {
  const box = $('run-' + side),
    input = $('file-' + side);
  input.onchange = () => {
    setFile(side, input.files[0]);
    input.value = '';
  };
  $('format-' + side).onchange = invalidate;
  $('remove-' + side).onclick = () => {
    files[side] = null;
    renderFile(side);
    invalidate();
    input.focus();
  };
  box.ondragover = (e) => {
    e.preventDefault();
    if (!busy) box.classList.add('drag');
  };
  box.ondragleave = () => box.classList.remove('drag');
  box.ondrop = (e) => {
    e.preventDefault();
    box.classList.remove('drag');
    if (!busy && e.dataTransfer.files.length > 1) {
      status(t('Drop one file per run.', '每次运行请放入一个文件。'), true);
      return;
    }
    setFile(side, e.dataTransfer.files[0]);
  };
}
function finish() {
  worker?.terminate();
  worker = null;
  setBusy(false);
}
function run() {
  if (busy) return;
  if (!files.a) {
    status(t('Select a baseline file first.', '请先选择基线文件。'), true);
    $('file-a').focus();
    return;
  }
  clearReport();
  status(t('Analyzing locally…', '正在本地分析…'));
  try {
    const job = new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' });
    worker = job;
    setBusy(true);
    job.onmessage = ({ data }) => {
      if (worker !== job) return;
      finish();
      if (data.error) {
        status(t('', '解析失败，请检查文件内容与格式。') + data.error, true);
        return;
      }
      status(!data.baseline.complete || (data.candidate && !data.candidate.complete)
        ? t('Incomplete coverage. Review diagnostics.', '解析不完整，请查看诊断。')
        : t('Analysis complete.', '分析完成。'));
      showReport(data, files);
      $('report-title').focus({ preventScroll: true });
      $('report').scrollIntoView({ block: 'start' });
    };
    job.onerror = (e) => {
      if (worker !== job) return;
      finish();
      status(e.message || t('Analysis failed.', '分析失败。'), true);
    };
    const input = (k) =>
      files[k] && { name: files[k].name, bytes: files[k].bytes, format: $('format-' + k).value };
    job.postMessage({ a: input('a'), b: input('b') });
  } catch (error) {
    finish();
    status(error.message, true);
  }
}
$('analyze').onclick = run;
$('cancel').onclick = () => {
  finish();
  status(t('Cancelled. Files kept.', '已取消，文件已保留。'));
  $('analyze').focus();
};
$('reset').onclick = () => {
  clearReport();
  for (const side of ['a', 'b']) {
    files[side] = null;
    renderFile(side);
    $('format-' + side).value = 'auto';
  }
  status(t('Workspace reset.', '工作台已重置。'));
};

async function example(serial) {
  if (busy) return;
  clearReport();
  setBusy(true);
  status(t('Loading synthetic data…', '正在载入合成数据…'));
  try {
    const names = serial ? ['demo-serial.log'] : ['demo-baseline.stdf', 'demo-candidate.stdf'];
    const [a, b] = await Promise.all(
      names.map(async (name) => {
        const res = await fetch('/' + name);
        if (!res.ok) throw Error(t('Sample unavailable.', '示例不可用。'));
        return { name, bytes: new Uint8Array(await res.arrayBuffer()), demo: true };
      }),
    );
    files.a = a;
    files.b = b ?? null;
    for (const side of ['a', 'b']) {
      $('format-' + side).value = 'auto';
      renderFile(side);
    }
    setBusy(false);
    run();
  } catch (error) {
    setBusy(false);
    status(error.message, true);
  }
}
$('sample').onclick = () => example(false);
$('serial').onclick = () => example(true);
