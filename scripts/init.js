// テンプレートを clone したフォルダを、新しい拡張機能の名前で初期化する。
// 使い方: npm run init -- <name> "<Display Name>" [--declarative]
//   例:   npm run init -- table-helper "Table Helper"
//
// 仮の名前（my-extension、My Extension、myExtension）を置き換え、README を拡張機能用のものに入れ替え、
// 公開しないファイル（CLAUDE.md、.claude/、.automation/、docs/）を .gitignore に足し、
// 初期化にだけ使うファイル（このスクリプトを含む）を消す。
// --declarative を付けると、contributes だけで完結する宣言だけの拡張機能（main なし）にする。
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const declarative = args.includes('--declarative');
const [name, displayName, ...rest] = args.filter((arg) => arg !== '--declarative');

if (!name || !displayName || rest.length > 0) {
  console.error('使い方: npm run init -- <name> "<Display Name>" [--declarative]');
  console.error('  例:   npm run init -- table-helper "Table Helper"');
  console.error('  --declarative  実行時のコードを持たない、宣言だけの拡張機能にする');
  process.exit(1);
}

// 処理の中身は out/ の実装を使う（単体テストで検証済み）。まだコンパイルされていなければ先に行う
const helperPath = path.join(root, 'out', 'tooling', 'initTemplate.js');
if (!fs.existsSync(helperPath)) {
  const compile = spawnSync('npm run compile-tests', { cwd: root, stdio: 'inherit', shell: true });
  if (compile.status !== 0) {
    process.exit(compile.status ?? 1);
  }
}
const { initTemplate } = require(helperPath);

try {
  initTemplate(root, { name, displayName, declarative });
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}

console.log(
  [
    '',
    name + '（' + displayName + '）として初期化しました。',
    '',
    '次にすること:',
    '  npm install   package-lock.json の名前と依存を合わせる',
    '  npm test      単体テストと統合テストが通ることを確かめる',
    '  git init -b main && git add -A && git commit -m "Initial commit"',
    '  gh repo create shou6/' + name + ' --private --source . --push',
    '  README.md、README.ja.md、CLAUDE.md に拡張機能の説明を書く',
    ...(declarative
      ? ['  CLAUDE.md から esbuild、src/extension.ts、l10n の記述を消す（宣言だけの拡張機能）']
      : []),
  ].join('\n')
);
