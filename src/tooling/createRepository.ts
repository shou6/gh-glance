/**
 * `npm run create` の手順を組み立てる（scripts/create.js が使う）。
 * テンプレートを clone して初期化し、GitHub に private のリポジトリを作るまで。
 * 実際にコマンドを動かすのはスクリプト側で、ここは何をどの順で動かすかだけを決める。
 */
import * as path from 'path';
import { validateName } from './initTemplate';

export interface CreateOptions {
  /** 拡張機能の ID で、リポジトリ名にもなる。例: table-helper */
  name: string;
  /** Marketplace やコマンドパレットに出る名前。例: Table Helper */
  displayName: string;
  /** 宣言だけの拡張機能（main なし）にする。npm run init に --declarative を渡す */
  declarative: boolean;
}

export interface RunStep {
  kind: 'run';
  /** 実行中に表示する見出し */
  title: string;
  command: string;
  args: string[];
  cwd: string;
  /** 成功したら止める。既にあってはいけないものを確かめる時に使う */
  abortIfSucceeds?: boolean;
}

export interface RemoveStep {
  kind: 'remove';
  title: string;
  path: string;
}

export type CreateStep = RunStep | RemoveStep;

/** GitHub のアカウント */
const OWNER = 'shou6';

const TEMPLATE_URL = 'https://github.com/' + OWNER + '/repo-template-vscode-extensions.git';

/** 新しいリポジトリを置くフォルダ（テンプレートと同じ親フォルダの下） */
const EXTENSIONS_DIR = 'vscode-extensions';

/**
 * 二重引用符で囲んでも、シェル（Windows の cmd.exe を含む）が解釈してしまう文字。
 * 引用の中でも % は環境変数、! は遅延展開、" は引用の終わりとして扱われる。
 */
const UNSAFE = /["%^&|<>!`$]/;

/** table-helper → Table Helper */
export function toDisplayName(name: string): string {
  return name
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/** npm run create -- <name> ["<Display Name>"] [--declarative] の引数を読む */
export function parseCreateArgs(args: string[]): CreateOptions {
  const declarative = args.includes('--declarative');
  const [name, displayName, ...rest] = args.filter((arg) => arg !== '--declarative');

  if (name === undefined || rest.length > 0) {
    throw new Error('使い方: npm run create -- <name> ["<Display Name>"] [--declarative]');
  }
  const invalid = validateName(name);
  if (invalid) {
    throw new Error(invalid);
  }
  const resolved = displayName ?? toDisplayName(name);
  if (resolved.trim() === '') {
    throw new Error('表示名が空です');
  }
  if (UNSAFE.test(resolved)) {
    throw new Error(
      '表示名に使えない文字があります（" % ^ & | < > ! ` $）: ' + JSON.stringify(resolved)
    );
  }
  return { name, displayName: resolved, declarative };
}

/** シェルに渡す形にする。空白を含む引数は二重引用符で囲む */
export function quoteArg(arg: string): string {
  if (UNSAFE.test(arg)) {
    throw new Error('シェルに渡せない文字を含む引数: ' + JSON.stringify(arg));
  }
  return /\s/.test(arg) ? '"' + arg + '"' : arg;
}

/**
 * シェルに渡す 1 行のコマンドにする。
 * 引数の配列とシェルを同時に使うと、Node が引数をエスケープせずに連結する（DEP0190）。
 */
export function toCommandLine(step: RunStep): string {
  return [step.command, ...step.args].map(quoteArg).join(' ');
}

/** 新しいリポジトリのフォルダ。テンプレートと同じ親フォルダにある vscode-extensions の下 */
export function targetDirectory(templateRoot: string, name: string): string {
  return path.join(path.dirname(templateRoot), EXTENSIONS_DIR, name);
}

/** README の「使い方」の手順。先頭で GitHub に同名のリポジトリが無いことを確かめる */
export function buildCreateSteps(options: CreateOptions, target: string): CreateStep[] {
  const repository = OWNER + '/' + options.name;
  const run = (title: string, command: string, args: string[]): RunStep => ({
    kind: 'run',
    title,
    command,
    args,
    cwd: target,
  });

  return [
    {
      ...run('GitHub に同名のリポジトリが無いことを確認', 'gh', ['repo', 'view', repository]),
      cwd: path.dirname(target),
      abortIfSucceeds: true,
    },
    {
      ...run('テンプレートを clone', 'git', ['clone', '--depth', '1', TEMPLATE_URL, target]),
      cwd: path.dirname(target),
    },
    // テンプレートの履歴を引き継がない。init も .git があると止まる
    { kind: 'remove', title: 'テンプレートの履歴を消す', path: path.join(target, '.git') },
    run('依存を入れる', 'npm', ['install']),
    run('名前を置き換えて初期化', 'npm', [
      'run',
      'init',
      '--',
      options.name,
      options.displayName,
      ...(options.declarative ? ['--declarative'] : []),
    ]),
    // package-lock.json の名前と依存を、初期化した package.json に合わせる
    run('依存を入れ直す', 'npm', ['install']),
    run('テスト', 'npm', ['test']),
    run('git リポジトリを作る', 'git', ['init', '-b', 'main']),
    run('ステージ', 'git', ['add', '-A']),
    run('最初のコミット', 'git', ['commit', '-m', 'Initial commit']),
    run('GitHub に private で作って push', 'gh', [
      'repo',
      'create',
      repository,
      '--private',
      '--source',
      '.',
      '--push',
    ]),
  ];
}
