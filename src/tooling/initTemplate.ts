/**
 * `npm run init` の中身（scripts/init.js が使う）。
 * テンプレートから作ったリポジトリを、新しい拡張機能の名前で初期化する。
 */
import * as fs from 'fs';
import * as path from 'path';

export interface InitOptions {
  /** 拡張機能の ID（package.json の name）。例: table-helper */
  name: string;
  /** Marketplace やコマンドパレットに出る名前。例: Table Helper */
  displayName: string;
  /** 宣言だけの拡張機能（main なし）にする。実行時のコード、バンドル、翻訳の仕組みを外す */
  declarative?: boolean;
}

/** テンプレートに書いてある仮の名前 */
const PLACEHOLDERS = {
  name: 'my-extension',
  displayName: 'My Extension',
  commandPrefix: 'myExtension',
};

/** 仮の名前のどれかに一致する */
export const PLACEHOLDER_PATTERN = new RegExp(Object.values(PLACEHOLDERS).join('|'));

/** 拡張機能用の README を置いているフォルダ。初期化で README と入れ替える */
const TEMPLATE_DIR = '.template';

/** 初期化にだけ使い、終わったら消すもの */
const INIT_ONLY = [
  TEMPLATE_DIR,
  'scripts/init.js',
  'src/tooling/initTemplate.ts',
  'src/test/unit/initTemplate.test.ts',
  // テンプレートから新しいリポジトリを作るスクリプト（npm run create）
  'scripts/create.js',
  'src/tooling/createRepository.ts',
  'src/test/unit/createRepository.test.ts',
  // テンプレート自身の CI（初期化した結果を検査する）
  '.github/workflows/template.yml',
  // 古いコンパイル結果が残ると、消したテストを mocha が動かしてしまう
  'out',
];

/**
 * 公開するリポジトリに入れないもの（AI 向けの指示と設定、作業メモ、公開手順などのメモ）。
 * テンプレートでは git で管理し、初期化で .gitignore に足す。
 * 初期化の後に git init すれば、最初のコミットから入らない（履歴の書き換えが要らない）。
 */
export const LOCAL_ONLY = ['CLAUDE.md', '.claude/', '.automation/', 'docs/'];

const LOCAL_ONLY_BLOCK = [
  '',
  '# 手元の開発環境だけで使うもの（AI 向けの指示と設定、作業メモ、公開手順などのメモ）',
  ...LOCAL_ONLY,
  '',
].join('\n');

/** 宣言だけの拡張機能で差し替えるファイルの置き場所（.template/ の中） */
const DECLARATIVE_DIR = 'declarative';

/** 宣言だけの拡張機能で消すもの。実行時のコード、バンドル、画面の文字列の翻訳 */
const DECLARATIVE_REMOVE = [
  'src/extension.ts',
  'src/hello.ts',
  'src/test/unit/hello.test.ts',
  'src/test/support/l10nStrings.ts',
  'esbuild.js',
  'l10n',
];

/** 置き換えの対象にしないフォルダ */
const SKIP_DIRS = new Set(['.git', 'node_modules', 'out', 'dist', '.vscode-test']);

/** 置き換えの対象にしないファイル（バイナリ） */
const BINARY = /\.(png|jpe?g|gif|ico|vsix)$/i;

/** 名前が使えない形なら、その理由を返す */
export function validateName(name: string): string | undefined {
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name)) {
    return (
      '名前は小文字の英字で始め、小文字・数字・ハイフンだけで書いてください' +
      '（ハイフンは連続させず、末尾にも置かない）: ' +
      JSON.stringify(name)
    );
  }
  return undefined;
}

/** table-helper → tableHelper */
export function toCamelCase(name: string): string {
  return name.replace(/-([a-z0-9])/g, (_, ch: string) => ch.toUpperCase());
}

/** 仮の名前を置き換える。1 回で置き換えるので、置き換えた結果がもう一度置き換わることはない */
export function replacePlaceholders(text: string, options: InitOptions): string {
  const values: Record<string, string> = {
    [PLACEHOLDERS.name]: options.name,
    [PLACEHOLDERS.displayName]: options.displayName,
    [PLACEHOLDERS.commandPrefix]: toCamelCase(options.name),
  };
  return text.replace(new RegExp(PLACEHOLDER_PATTERN.source, 'g'), (match) => values[match]);
}

/** package.json から npm run init と npm run create の行を消す。整形を崩さないよう、行単位で消す */
function removeInitScript(packageJson: string): string {
  return packageJson.replace(/^[ \t]*"(init|create)": "[^"\n]*",?\r?\n/gm, '');
}

interface PackageJson {
  main?: string;
  l10n?: string;
  activationEvents?: string[];
  files?: string[];
  contributes?: { commands?: unknown[] };
  scripts?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

/** package.json から main、l10n、コマンド、バンドル用の scripts と依存を外す */
function toDeclarativePackageJson(text: string): string {
  const pkg = JSON.parse(text) as PackageJson;
  delete pkg.main;
  delete pkg.l10n;
  delete pkg.activationEvents;
  pkg.files = (pkg.files ?? []).filter((entry) => !/^(dist|l10n)\//.test(entry));
  if (pkg.contributes) {
    delete pkg.contributes.commands;
  }
  const scripts = pkg.scripts ?? {};
  delete scripts.package;
  delete scripts['watch:esbuild'];
  delete scripts['watch:tsc'];
  scripts['vscode:prepublish'] = 'npm run compile';
  scripts.compile = 'npm run check-types && npm run lint';
  scripts.watch = 'tsc --noEmit --watch --project tsconfig.json';
  delete pkg.devDependencies?.esbuild;
  delete pkg.devDependencies?.['npm-run-all'];
  return JSON.stringify(pkg, null, 2) + '\n';
}

/** package.nls*.json から、消したコマンドの文字列を外す */
function removeCommandStrings(text: string): string {
  const nls = JSON.parse(text) as Record<string, string>;
  for (const key of Object.keys(nls)) {
    if (key.startsWith('command.')) {
      delete nls[key];
    }
  }
  return JSON.stringify(nls, null, 2) + '\n';
}

function rewrite(file: string, transform: (text: string) => string): void {
  fs.writeFileSync(file, transform(fs.readFileSync(file, 'utf8')));
}

/** 宣言だけの拡張機能にする。差し替えのファイルを上書きし、要らないものを消す */
function applyDeclarative(root: string): void {
  fs.cpSync(path.join(root, TEMPLATE_DIR, DECLARATIVE_DIR), root, { recursive: true });
  for (const entry of DECLARATIVE_REMOVE) {
    fs.rmSync(path.join(root, entry), { recursive: true, force: true });
  }
  rewrite(path.join(root, 'package.json'), toDeclarativePackageJson);
  for (const nls of ['package.nls.json', 'package.nls.ja.json']) {
    rewrite(path.join(root, nls), removeCommandStrings);
  }
}

function listTextFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return SKIP_DIRS.has(entry.name) ? [] : listTextFiles(full);
    }
    return BINARY.test(entry.name) ? [] : [full];
  });
}

export function initTemplate(root: string, options: InitOptions): void {
  const error = validateName(options.name);
  if (error) {
    throw new Error(error);
  }
  if (options.displayName.trim() === '') {
    throw new Error('表示名が空です');
  }
  const templateDir = path.join(root, TEMPLATE_DIR);
  if (!fs.existsSync(templateDir)) {
    throw new Error(TEMPLATE_DIR + '/ がありません。このリポジトリは初期化済みです');
  }
  if (fs.existsSync(path.join(root, '.git'))) {
    throw new Error(
      '.git があります。テンプレートの履歴を引き継がないよう、.git を消してから初期化してください'
    );
  }

  for (const readme of ['README.md', 'README.ja.md']) {
    fs.copyFileSync(path.join(templateDir, readme), path.join(root, readme));
  }
  if (options.declarative) {
    applyDeclarative(root);
  }
  for (const entry of INIT_ONLY) {
    fs.rmSync(path.join(root, entry), { recursive: true, force: true });
  }

  const packageJson = path.join(root, 'package.json');
  fs.writeFileSync(packageJson, removeInitScript(fs.readFileSync(packageJson, 'utf8')));
  fs.appendFileSync(path.join(root, '.gitignore'), LOCAL_ONLY_BLOCK);

  for (const file of listTextFiles(root)) {
    const text = fs.readFileSync(file, 'utf8');
    const replaced = replacePlaceholders(text, options);
    if (replaced !== text) {
      fs.writeFileSync(file, replaced);
    }
  }
}
