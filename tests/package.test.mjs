import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fixture, textFixture } from './fixture.mjs';

const json = file => JSON.parse(readFileSync(file, 'utf8'));
const { name, version, files } = json('package.json');
const tarball = name + '-' + version + '.tgz';
const installFlags = ['--offline', '--ignore-scripts', '--no-audit', '--no-fund', '--prefix'];
const descriptor = json('public/ai-tool.json');
const readme = readFileSync('README.md', 'utf8');
const expected = [
  'LICENSE', 'README.md', 'package.json',
  'bin/local.mjs', 'bin/mcp.mjs', 'bin/testtrace.mjs',
  'src/core.mjs', 'src/evidence.mjs', 'src/stdf.mjs', 'src/text.mjs',
  'public/demo-baseline.stdf', 'public/demo-candidate.stdf',
  'public/demo-expected.json', 'public/demo-serial.log',
].sort();

test('release metadata, installer and MCP examples agree', () => {
  const lock = json('package-lock.json');
  for (const meta of [lock, lock.packages[''], descriptor]) {
    assert.equal(meta.name, name);
    assert.equal(meta.version, version);
  }
  for (const file of ['index.html', 'zh.html']) {
    const data = readFileSync(file, 'utf8').match(/<script type="application\/ld\+json">([^<]+)<\/script>/);
    assert.equal(JSON.parse(data[1]).softwareVersion, version);
  }
  const install = [
    'TT_HOME="$(pwd -P)/testtrace-local"',
    `mkdir "$TT_HOME" && npm install ${installFlags.join(' ')} "$TT_HOME" ./${tarball}`,
    'TT="$TT_HOME/node_modules/.bin/testtrace"',
    'DEMO="$TT_HOME/node_modules/testtrace/public"',
  ].join('\n');
  assert.equal(descriptor.installation.commands.join('\n'), install);
  for (const file of ['README.md', 'public/guide.html', 'public/guide-zh.html']) {
    const doc = readFileSync(file, 'utf8').replaceAll('&amp;', '&');
    assert.ok(doc.includes(install), file);
    for (const line of Object.values(descriptor.interfaces.cli)) assert.ok(doc.includes(line), file);
  }
  assert.ok(readFileSync('public/llms.txt', 'utf8').includes(tarball));
  const [server, evidence] = Array.from(readme.matchAll(/```json\n(.+)\n```/g), m => JSON.parse(m[1]));
  const { command, args, read_original_evidence } = descriptor.interfaces.mcp;
  assert.deepEqual(server, { command, args });
  assert.equal(command, 'node');
  const root = '/absolute/path/to/testtrace-local/node_modules/testtrace';
  assert.deepEqual(args, [root + '/bin/mcp.mjs']);
  assert.deepEqual(evidence, { input: root + '/public/demo-candidate.stdf', source: read_original_evidence.examples[0] });
});

function run(command, args, options, status = 0) {
  const result = spawnSync(command, args, { ...options, encoding: 'utf8', timeout: 30000 });
  if (result.error) throw result.error;
  assert.equal(result.status, status, result.stderr);
  if (status) assert.equal(result.stdout, '');
  return status ? result.stderr : result.stdout;
}

async function initialize(t, executable, cwd) {
  const server = spawn(executable, [], { cwd, timeout: 20000 });
  t.after(() => server.kill());
  const closed = once(server, 'close');
  let stderr = '';
  server.stderr.on('data', chunk => { stderr += chunk; });
  const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]();
  const send = message => server.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  let id = 0;
  async function request(method, params) {
    send({ id: ++id, method, params });
    const line = await lines.next();
    assert.ok(!line.done, stderr || 'Unexpected MCP EOF');
    const message = JSON.parse(line.value);
    assert.deepEqual(message, { jsonrpc: '2.0', id, result: message.result });
    return message.result;
  }
  const protocolVersion = '2025-06-18';
  const init = await request('initialize', { protocolVersion, capabilities: {}, clientInfo: { name: 'package-test', version: '1' } });
  assert.deepEqual(init, { protocolVersion, capabilities: { tools: {} }, serverInfo: { name, version } });
  send({ method: 'notifications/initialized' });
  const { tools } = await request('tools/list', {});
  assert.deepEqual(tools.map(tool => tool.name), descriptor.interfaces.mcp.tools);
  return {
    async call(name, args, error = false) {
      const result = await request('tools/call', { name, arguments: args });
      assert.equal(result.isError ?? false, error);
      assert.equal(result.content.length, 1);
      assert.equal(result.content[0].type, 'text');
      return result.content[0].text;
    },
    async finish() {
      server.stdin.end();
      assert.equal((await lines.next()).done, true);
      assert.deepEqual(await closed, [0, null]);
      assert.equal(stderr, '');
    },
  };
}

test('pack twice, install offline and round-trip the bundled synthetic evidence outside the install', async t => {
  const temp = mkdtempSync(join(realpathSync(tmpdir()), 'testtrace package '));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const home = join(temp, 'testtrace-local');
  const cwd = join(temp, 'other cwd');
  mkdirSync(home);
  mkdirSync(cwd);
  const env = { ...process.env, npm_config_cache: join(temp, 'cache'), npm_config_offline: 'true',
    npm_config_update_notifier: 'false', npm_config_userconfig: join(temp, 'empty.npmrc') };
  const pack = destination => JSON.parse(run('npm', [
    'pack', '--offline', '--ignore-scripts', '--json', '--pack-destination', destination,
  ], { env }))[0];
  const info = pack(temp);
  assert.equal(info.filename, tarball);
  assert.deepEqual([...files, 'package.json'].sort(), expected);
  assert.deepEqual(info.files.map(f => f.path).sort(), expected);
  assert.deepEqual(info.bundled, []);
  pack(cwd);
  assert.deepEqual(readFileSync(join(temp, tarball)), readFileSync(join(cwd, tarball)));

  run('npm', ['install', ...installFlags, home, './' + tarball], { cwd: temp, env });
  assert.deepEqual(Object.keys(json(join(home, 'package-lock.json')).packages).sort(), ['', 'node_modules/testtrace']);
  const modules = join(home, 'node_modules');
  const root = join(modules, 'testtrace');
  const demo = join(root, 'public');
  const executable = join(modules, '.bin/testtrace');
  const cli = (...args) => run(executable, args, { cwd });
  const cliError = (...args) => run(executable, args, { cwd }, 1);
  run(process.execPath, ['--input-type=module', '-e', "import { analyze } from 'testtrace'; import { parseSTDF } from 'testtrace/stdf'"], { cwd: home });
  assert.match(cli('--help'), /testtrace evidence/);
  const mcp = await initialize(t, join(modules, '.bin/testtrace-mcp'), cwd);
  const baseline = join(demo, 'demo-baseline.stdf');
  const candidate = join(demo, 'demo-candidate.stdf');
  assert.deepEqual(readFileSync(baseline), fixture().bytes);
  assert.ok(readme.includes('"$TT" compare "$DEMO/demo-baseline.stdf" "$DEMO/demo-candidate.stdf" --format md'));
  assert.match(cli('compare', baseline, candidate, '--format', 'md'), /## Comparison/);
  assert.match(await mcp.call('compare_test_runs', { baseline, candidate }), /Comparisons are descriptive/);

  const bytes = fixture({ candidate: true }).bytes;
  const serial = textFixture().text;
  const examples = descriptor.interfaces.mcp.read_original_evidence.examples;
  for (const [file, original, raw, example] of [
    ['demo-candidate.stdf', bytes, bytes.subarray(239, 292).toString('hex').match(/../g).join(' '), examples[0]],
    ['demo-serial.log', Buffer.from(serial), serial.split('\n')[1], examples[1]],
  ]) {
    const input = join(demo, file);
    assert.deepEqual(readFileSync(input), original);
    const context = await mcp.call('analyze_test_log', { input });
    assert.equal(cli('analyze', input, '--format', 'context'), context + '\n');
    assert.ok(!context.includes(temp));
    const source = JSON.parse(context.match(/source=(\{[^{}]+\})/)[1]);
    assert.deepEqual(source, example);
    assert.ok(readme.includes(`"$TT" analyze "$DEMO/${file}" --format context`));
    assert.ok(readme.includes(`"$TT" evidence "$DEMO/${file}" --source '${JSON.stringify(source)}'`));
    assert.equal(cli('evidence', input, '--source', JSON.stringify(source)), raw + '\n');
    assert.equal(await mcp.call('read_original_evidence', { input, source }), raw);
  }

  const missing = join(cwd, 'missing.stdf');
  const error = cliError('analyze', missing);
  assert.match(error, /ENOENT/);
  assert.ok(!error.includes(temp));
  assert.equal(await mcp.call('analyze_test_log', { input: missing }, true), 'File or directory not found (ENOENT)');
  assert.match(await mcp.call('analyze_test_log', { input: 'relative' }, true), /Absolute local path required/);
  const source = { kind: 'byte', offset: bytes.length, length: 1 };
  assert.match(cliError('evidence', candidate, '--source', JSON.stringify(source)), /Byte range exceeds input/);
  cli('analyze', candidate, '--output', 'report.json');
  const report = readFileSync(join(cwd, 'report.json'));
  assert.match(cliError('analyze', baseline, '--output', 'report.json'), /EEXIST/);
  assert.deepEqual(readFileSync(join(cwd, 'report.json')), report);
  assert.equal(await mcp.call('read_original_evidence', { input: candidate, source }, true), 'Byte range exceeds input');
  await mcp.finish();

  for (const file of expected) {
    const installed = readFileSync(join(root, file));
    assert.deepEqual(installed, readFileSync(file), file);
    assert.doesNotMatch(installed.toString(), /\/(Users|home|private\/var|private\/tmp)\/|[A-Z]:\\Users\\/i, file);
    assert.ok(!installed.includes(process.cwd()), file);
  }
});
