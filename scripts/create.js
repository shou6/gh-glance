// テンプレートから新しい拡張機能のリポジトリを作る。README の「使い方」の手順を一度に行う。
// 使い方: npm run create -- <name> ["<Display Name>"] [--declarative]
//   例:   npm run create -- table-helper
//         npm run create -- foreman "Foreman for Claude Code"
//
// テンプレートと同じ親フォルダにある vscode-extensions/<name> に clone し、初期化とテストを経て、
// GitHub に private のリポジトリを作って push する。表示名を省くと名前から作る（table-helper → Table Helper）。
// clone するのは GitHub のテンプレートなので、テンプレートの変更は push してから使う。
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');

// 手順の組み立ては out/ の実装を使う（単体テストで検証済み）。まだコンパイルされていなければ先に行う
const helperPath = path.join(root, 'out', 'tooling', 'createRepository.js');
if (!fs.existsSync(helperPath)) {
  const compile = spawnSync('npm run compile-tests', { cwd: root, stdio: 'inherit', shell: true });
  if (compile.status !== 0) {
    process.exit(compile.status ?? 1);
  }
}
const { buildCreateSteps, parseCreateArgs, targetDirectory, toCommandLine } = require(helperPath);

let options;
try {
  options = parseCreateArgs(process.argv.slice(2));
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}

const target = targetDirectory(root, options.name);
if (fs.existsSync(target)) {
  console.error(
    target + ' は既にあります。別の名前にするか、フォルダを消してから実行してください。'
  );
  process.exit(1);
}
fs.mkdirSync(path.dirname(target), { recursive: true });

// gh が無い、またはログインしていないと、同名のリポジトリの確認が「無い」と誤って通ってしまう
const auth = spawnSync('gh auth status', { stdio: 'ignore', shell: true });
if (auth.status !== 0) {
  console.error('gh が見つからないか、ログインしていません。gh auth login を実行してください。');
  process.exit(1);
}

// Windows では npm が .cmd なので、シェル経由で 1 行のコマンドとして渡す
const steps = buildCreateSteps(options, target);
for (const [index, step] of steps.entries()) {
  const label = '[' + (index + 1) + '/' + steps.length + '] ' + step.title;

  if (step.kind === 'remove') {
    console.log('\n' + label + ': ' + step.path);
    fs.rmSync(step.path, { recursive: true, force: true });
    continue;
  }

  const commandLine = toCommandLine(step);
  console.log('\n' + label + ': ' + commandLine);
  const result = spawnSync(commandLine, {
    cwd: step.cwd,
    stdio: step.abortIfSucceeds ? 'ignore' : 'inherit',
    shell: true,
  });

  if (step.abortIfSucceeds) {
    if (result.status === 0) {
      console.error('\n' + label + ': 既にあるため、何も作らずに止めました。');
      process.exit(1);
    }
    continue;
  }
  if (result.status !== 0) {
    console.error('\n' + label + ' が失敗しました。');
    if (fs.existsSync(target)) {
      console.error(
        '作りかけのフォルダが残っています。直してやり直す時は消してください: ' + target
      );
    }
    process.exit(result.status ?? 1);
  }
}

console.log(
  [
    '',
    options.name + '（' + options.displayName + '）のリポジトリを作りました。',
    '  フォルダ: ' + target,
    '  GitHub:   https://github.com/shou6/' + options.name,
    '',
    '次にすること（README の「初期化の後に、次を手で直す」を参照）:',
    '  README.md、README.ja.md、CLAUDE.md に拡張機能の説明を書く',
    ...(options.declarative
      ? ['  CLAUDE.md から esbuild、src/extension.ts、l10n の記述を消す（宣言だけの拡張機能）']
      : []),
  ].join('\n')
);
