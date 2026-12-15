import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  initTemplate,
  InitOptions,
  PLACEHOLDER_PATTERN,
  replacePlaceholders,
  toCamelCase,
  validateName,
} from '../../tooling/initTemplate';

// out/test/unit から見たプロジェクトルート
const ROOT = path.resolve(__dirname, '../../..');

/** コピーしないフォルダ。out/ は初期化で消えることを確かめるため、別に作る */
const SKIP = new Set(['.git', 'node_modules', 'out', 'dist', '.vscode-test']);

const OPTIONS: InitOptions = { name: 'table-helper', displayName: 'Table Helper' };

/** リポジトリを一時ディレクトリにコピーする。本物のリポジトリは書き換えない */
function copyRepository(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'init-template-'));
  fs.cpSync(ROOT, dir, {
    recursive: true,
    filter: (source) => !SKIP.has(path.basename(source)) || source === ROOT,
  });
  fs.mkdirSync(path.join(dir, 'out', 'tooling'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'out', 'tooling', 'initTemplate.js'), '');
  return dir;
}

/** バイナリを除いた全ファイル（相対パス） */
function textFiles(dir: string, base = dir): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return textFiles(full, base);
    }
    return /\.(png|jpe?g|gif|ico|vsix)$/i.test(entry.name) ? [] : [path.relative(base, full)];
  });
}

function read(dir: string, file: string): string {
  return fs.readFileSync(path.join(dir, file), 'utf8');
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

function readPackage(dir: string): PackageJson {
  return JSON.parse(read(dir, 'package.json')) as PackageJson;
}

/** .gitignore の、コメントと空行を除いた行 */
function gitignoreLines(dir: string): string[] {
  return read(dir, '.gitignore')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
}

/** src の .ts の相対 import のうち、指す先のファイルが無いもの（「ファイル: import 先」） */
function brokenImports(dir: string): string[] {
  const src = path.join(dir, 'src');
  return textFiles(src)
    .filter((file) => file.endsWith('.ts'))
    .flatMap((file) => {
      const text = read(src, file);
      return [...text.matchAll(/from '(\.[^']+)'/g)]
        .map((m) => m[1])
        .filter((target) => !fs.existsSync(path.join(src, path.dirname(file), target + '.ts')))
        .map((target) => file.replace(/\\/g, '/') + ': ' + target);
    });
}

suite('validateName', () => {
  test('小文字・数字・ハイフンの名前を受け付ける', () => {
    for (const name of ['table-helper', 'foo', 'foo2', 'a-b-c']) {
      assert.strictEqual(validateName(name), undefined, name);
    }
  });

  test('npm と Marketplace で使えない形の名前を拒否する', () => {
    for (const name of [
      '',
      'TableHelper',
      '2foo',
      '-foo',
      'foo-',
      'foo--bar',
      'foo_bar',
      'foo bar',
    ]) {
      assert.ok(validateName(name), JSON.stringify(name));
    }
  });
});

suite('toCamelCase', () => {
  test('ハイフン区切りの名前を、コマンドの接頭辞に使う camelCase にする', () => {
    assert.strictEqual(toCamelCase('table-helper'), 'tableHelper');
    assert.strictEqual(toCamelCase('a-b-c'), 'aBC');
    assert.strictEqual(toCamelCase('foo'), 'foo');
  });
});

suite('replacePlaceholders', () => {
  test('名前、表示名、コマンドの接頭辞を置き換える', () => {
    const text = 'my-extension / My Extension / myExtension.helloWorld';
    assert.strictEqual(
      replacePlaceholders(text, OPTIONS),
      'table-helper / Table Helper / tableHelper.helloWorld'
    );
  });

  test('置き換えた結果を、もう一度置き換えない', () => {
    const options = { name: 'my-extension-pro', displayName: 'My Extension Pro' };
    assert.strictEqual(
      replacePlaceholders('my-extension, My Extension', options),
      'my-extension-pro, My Extension Pro'
    );
  });
});

suite('initTemplate', () => {
  test('package.json の名前、表示名、コマンド、リポジトリの URL を置き換える', () => {
    const dir = copyRepository();
    initTemplate(dir, OPTIONS);
    const pkg = JSON.parse(read(dir, 'package.json')) as {
      name: string;
      displayName: string;
      repository: { url: string };
      contributes: { commands: { command: string; category: string }[] };
      scripts: Record<string, string>;
    };
    assert.strictEqual(pkg.name, 'table-helper');
    assert.strictEqual(pkg.displayName, 'Table Helper');
    assert.match(pkg.repository.url, /\/table-helper\.git$/);
    assert.deepStrictEqual(
      pkg.contributes.commands.map((c) => [c.command, c.category]),
      [['tableHelper.helloWorld', 'Table Helper']]
    );
  });

  test('テンプレート以外のどのファイルにも、仮の名前が残らない', () => {
    const dir = copyRepository();
    initTemplate(dir, OPTIONS);
    const left = textFiles(dir).filter((file) => PLACEHOLDER_PATTERN.test(read(dir, file)));
    assert.deepStrictEqual(left, []);
  });

  test('README をテンプレートの説明から、拡張機能の README に入れ替える', () => {
    const dir = copyRepository();
    const english = read(dir, '.template/README.md');
    const japanese = read(dir, '.template/README.ja.md');
    initTemplate(dir, OPTIONS);
    assert.strictEqual(read(dir, 'README.md'), replacePlaceholders(english, OPTIONS));
    assert.strictEqual(read(dir, 'README.ja.md'), replacePlaceholders(japanese, OPTIONS));
    assert.ok(!fs.existsSync(path.join(dir, '.template')));
  });

  test('初期化にだけ使うファイルと npm run init を消す', () => {
    const dir = copyRepository();
    initTemplate(dir, OPTIONS);
    for (const file of [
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
    ]) {
      assert.ok(!fs.existsSync(path.join(dir, file)), file + ' が残っている');
    }
    const pkg = JSON.parse(read(dir, 'package.json')) as { scripts: Record<string, string> };
    assert.strictEqual(pkg.scripts.init, undefined);
    assert.strictEqual(pkg.scripts.create, undefined);
    assert.ok(pkg.scripts.compile, 'ほかの scripts まで消えている');
  });

  test('初期化済みのリポジトリでもう一度実行すると、何も変えずに例外にする', () => {
    const dir = copyRepository();
    initTemplate(dir, OPTIONS);
    const before = read(dir, 'package.json');
    assert.throws(() => initTemplate(dir, { name: 'other', displayName: 'Other' }));
    assert.strictEqual(read(dir, 'package.json'), before);
  });

  test('公開しないファイル（AI 向けの指示と設定、作業メモ、docs）を git の管理外にする', () => {
    const dir = copyRepository();
    initTemplate(dir, OPTIONS);
    const ignored = gitignoreLines(dir);
    for (const entry of ['CLAUDE.md', '.claude/', '.automation/', 'docs/']) {
      assert.ok(ignored.includes(entry), entry + ' が .gitignore に無い');
    }
    // 管理外にするだけで、手元のファイルは残す
    assert.ok(fs.existsSync(path.join(dir, 'CLAUDE.md')));
    assert.ok(fs.existsSync(path.join(dir, 'docs', 'publishing.md')));
  });

  test('テンプレートのリポジトリ自身は、公開しないファイルも git で管理している', () => {
    const ignored = gitignoreLines(ROOT);
    for (const entry of ['CLAUDE.md', '.claude/', '.automation/', 'docs/']) {
      assert.ok(!ignored.includes(entry), entry + ' がテンプレートの .gitignore にある');
    }
  });

  test('.git があれば（テンプレートの履歴を引き継ぐので）何も変えずに例外にする', () => {
    const dir = copyRepository();
    fs.mkdirSync(path.join(dir, '.git'));
    const before = read(dir, 'package.json');
    assert.throws(() => initTemplate(dir, OPTIONS), /\.git/);
    assert.strictEqual(read(dir, 'package.json'), before);
    assert.ok(fs.existsSync(path.join(dir, '.template')));
  });

  test('宣言だけの指定が無ければ、実行時のコードとビルドの仕組みを残す', () => {
    const dir = copyRepository();
    initTemplate(dir, OPTIONS);
    for (const file of ['src/extension.ts', 'esbuild.js', 'l10n']) {
      assert.ok(fs.existsSync(path.join(dir, file)), file + ' が無い');
    }
    assert.strictEqual(readPackage(dir).main, './dist/extension.js');
  });

  test('src の相対 import は、すべて実在するファイルを指している', () => {
    const dir = copyRepository();
    initTemplate(dir, OPTIONS);
    assert.deepStrictEqual(brokenImports(dir), []);
  });

  test('名前か表示名が不正なら、何も変えずに例外にする', () => {
    const dir = copyRepository();
    const before = read(dir, 'package.json');
    assert.throws(() => initTemplate(dir, { name: 'Bad Name', displayName: 'Bad' }));
    assert.throws(() => initTemplate(dir, { name: 'good-name', displayName: '  ' }));
    assert.strictEqual(read(dir, 'package.json'), before);
    assert.ok(fs.existsSync(path.join(dir, '.template')));
  });
});

/**
 * 宣言だけの拡張機能（contributes だけで完結し、main を持たない）として初期化する。
 * 実行時のコード、バンドル、画面の文字列の翻訳が要らないので、それらをまとめて外す。
 */
suite('initTemplate: 宣言だけの拡張機能', () => {
  const DECLARATIVE: InitOptions = { ...OPTIONS, declarative: true };

  test('実行時のコード、バンドル、翻訳の仕組みとそのテストを消す', () => {
    const dir = copyRepository();
    initTemplate(dir, DECLARATIVE);
    for (const file of [
      'src/extension.ts',
      'src/hello.ts',
      'src/test/unit/hello.test.ts',
      'src/test/support/l10nStrings.ts',
      'esbuild.js',
      'l10n',
    ]) {
      assert.ok(!fs.existsSync(path.join(dir, file)), file + ' が残っている');
    }
  });

  test('package.json から main、l10n、コマンド、バンドル用の scripts と依存を外す', () => {
    const dir = copyRepository();
    initTemplate(dir, DECLARATIVE);
    const pkg = readPackage(dir);
    assert.strictEqual(pkg.main, undefined);
    assert.strictEqual(pkg.l10n, undefined);
    assert.strictEqual(pkg.activationEvents, undefined);
    assert.strictEqual(pkg.contributes?.commands, undefined);
    assert.deepStrictEqual(
      (pkg.files ?? []).filter((entry) => /^(dist|l10n)\//.test(entry)),
      []
    );
    assert.strictEqual(pkg.devDependencies?.esbuild, undefined);
    assert.strictEqual(pkg.devDependencies?.['npm-run-all'], undefined);
    assert.deepStrictEqual(
      Object.entries(pkg.scripts ?? {}).filter(([, command]) =>
        /esbuild|npm-run-all|run package/.test(command)
      ),
      []
    );
    assert.strictEqual(pkg.scripts?.package, undefined);
    assert.strictEqual(pkg.scripts?.['vscode:prepublish'], 'npm run compile');
    assert.strictEqual(pkg.scripts?.compile, 'npm run check-types && npm run lint');
    // ほかの scripts と依存は残す
    assert.ok(pkg.scripts?.test);
    assert.ok(pkg.devDependencies?.typescript);
  });

  test('package.nls から、消したコマンドの文字列を外す', () => {
    const dir = copyRepository();
    initTemplate(dir, DECLARATIVE);
    for (const file of ['package.nls.json', 'package.nls.ja.json']) {
      const nls = JSON.parse(read(dir, file)) as Record<string, string>;
      assert.deepStrictEqual(Object.keys(nls), ['description'], file);
    }
  });

  test('F5 と watch のタスクから、バンドルの手順を外す', () => {
    const dir = copyRepository();
    initTemplate(dir, DECLARATIVE);
    const launch = read(dir, '.vscode/launch.json');
    assert.ok(!launch.includes('preLaunchTask'), launch);
    assert.ok(!launch.includes('outFiles'), launch);
    assert.ok(!read(dir, '.vscode/tasks.json').includes('esbuild'));
  });

  test('統合テストはコマンドを前提にしない', () => {
    const dir = copyRepository();
    initTemplate(dir, DECLARATIVE);
    const integration = read(dir, 'src/test/integration/extension.test.ts');
    assert.ok(!/commands|helloWorld/.test(integration), integration);
  });

  test('src の相対 import は、すべて実在するファイルを指している', () => {
    const dir = copyRepository();
    initTemplate(dir, DECLARATIVE);
    assert.deepStrictEqual(brokenImports(dir), []);
  });

  test('仮の名前は残らず、テンプレートの置き場所も消える', () => {
    const dir = copyRepository();
    initTemplate(dir, DECLARATIVE);
    const left = textFiles(dir).filter((file) => PLACEHOLDER_PATTERN.test(read(dir, file)));
    assert.deepStrictEqual(left, []);
    assert.ok(!fs.existsSync(path.join(dir, '.template')));
  });
});

suite('package.json: init スクリプト', () => {
  test('npm run init で scripts/init.js を実行する', () => {
    const pkg = JSON.parse(read(ROOT, 'package.json')) as { scripts?: Record<string, string> };
    assert.match(pkg.scripts?.init ?? '', /scripts\/init\.js/);
  });
});
