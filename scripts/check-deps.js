// dependabot の更新を取り込んだ後に、依存関係が壊れていないかを一度に確かめる。
// 使い方: npm run check:deps
//
// npm install → 型検査・lint・ビルド → 単体テストと統合テスト → npm audit → npm outdated。
// 途中で失敗しても最後まで動かし、最後に手順ごとの成否をまとめて出す。
// audit と outdated は結果を見せるだけで、失敗の扱いにしない。
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');

// 手順の組み立ては out/ の実装を使う（単体テストで検証済み）。まだコンパイルされていなければ先に行う
const helperPath = path.join(root, 'out', 'tooling', 'checkDeps.js');
if (!fs.existsSync(helperPath)) {
  const compile = spawnSync('npm run compile-tests', {
    cwd: root,
    stdio: 'inherit',
    shell: true,
  });
  if (compile.status !== 0) {
    process.exit(compile.status ?? 1);
  }
}
const { buildCheckSteps, summarizeCheck } = require(helperPath);
const { needsShell, toShellCommand } = require(path.join(root, 'out', 'tooling', 'tryExtension.js'));

const useShell = needsShell(process.platform);
const steps = buildCheckSteps();
const results = [];

for (const [index, step] of steps.entries()) {
  const commandLine = toShellCommand(step);
  console.log('\n[' + (index + 1) + '/' + steps.length + '] ' + step.title + ': ' + commandLine);

  // シェルを使う時は 1 行で渡す（引数の配列と併用すると Node がエスケープせずに連結する）
  const result = useShell
    ? spawnSync(commandLine, { cwd: root, stdio: 'inherit', shell: true })
    : spawnSync(step.command, step.args, { cwd: root, stdio: 'inherit' });
  results.push({ step, status: result.error ? null : result.status });
}

const summary = summarizeCheck(results);
console.log(['', '結果:', ...summary.lines.map((line) => '  ' + line)].join('\n'));
process.exit(summary.exitCode);
