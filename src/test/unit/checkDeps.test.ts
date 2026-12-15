import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { buildCheckSteps, CheckStep, summarizeCheck } from '../../tooling/checkDeps';
import { toShellCommand } from '../../tooling/tryExtension';

// out/test/unit から見たプロジェクトルート
const ROOT = path.resolve(__dirname, '../../..');

const commandLine = (step: CheckStep): string => [step.command, ...step.args].join(' ');

suite('buildCheckSteps', () => {
  test('install → compile → 単体・統合テスト → audit → outdated の順に並べる', () => {
    assert.deepStrictEqual(buildCheckSteps().map(commandLine), [
      'npm install',
      'npm run compile',
      'npm test',
      'npm audit',
      'npm outdated',
    ]);
  });

  test('npm ci は使わない（watch が esbuild.exe を掴んでいると node_modules が壊れる）', () => {
    for (const step of buildCheckSteps()) {
      assert.notDeepStrictEqual(step.args[0], 'ci', commandLine(step));
    }
  });

  test('audit と outdated は情報として出すだけで、失敗の扱いにしない', () => {
    const informational = buildCheckSteps()
      .filter((step) => step.informational)
      .map(commandLine);
    assert.deepStrictEqual(informational, ['npm audit', 'npm outdated']);
  });

  test('どの手順もシェルに 1 行で渡せる', () => {
    for (const step of buildCheckSteps()) {
      assert.doesNotThrow(() => toShellCommand(step), JSON.stringify(step));
    }
  });
});

suite('summarizeCheck', () => {
  const required: CheckStep = { title: 'ビルド', command: 'npm', args: ['run', 'compile'] };
  const info: CheckStep = {
    title: '脆弱性',
    command: 'npm',
    args: ['audit'],
    informational: true,
  };

  test('すべて成功なら終了コード 0', () => {
    const summary = summarizeCheck([
      { step: required, status: 0 },
      { step: info, status: 0 },
    ]);
    assert.strictEqual(summary.exitCode, 0);
  });

  test('失敗の扱いになる手順が 1 つでも失敗したら終了コード 1', () => {
    const summary = summarizeCheck([
      { step: required, status: 2 },
      { step: info, status: 0 },
    ]);
    assert.strictEqual(summary.exitCode, 1);
  });

  test('起動できなかった手順（status が null）も失敗として数える', () => {
    const summary = summarizeCheck([{ step: required, status: null }]);
    assert.strictEqual(summary.exitCode, 1);
  });

  test('情報だけの手順が 0 以外で終わっても終了コードは 0', () => {
    const summary = summarizeCheck([
      { step: required, status: 0 },
      { step: info, status: 1 },
    ]);
    assert.strictEqual(summary.exitCode, 0);
  });

  test('手順ごとに 1 行ずつ、見出しと成否を出す', () => {
    const summary = summarizeCheck([
      { step: required, status: 1 },
      { step: info, status: 1 },
    ]);
    assert.strictEqual(summary.lines.length, 2);
    assert.match(summary.lines[0], /NG/);
    assert.match(summary.lines[0], /ビルド/);
    assert.match(summary.lines[1], /要確認/);
    assert.match(summary.lines[1], /脆弱性/);
  });

  test('成功した手順は OK と出す', () => {
    const summary = summarizeCheck([{ step: required, status: 0 }]);
    assert.match(summary.lines[0], /OK/);
  });
});

suite('package.json: check:deps スクリプト', () => {
  test('npm run check:deps で scripts/check-deps.js を実行する', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>;
    };
    assert.match(pkg.scripts?.['check:deps'] ?? '', /scripts\/check-deps\.js/);
  });
});
