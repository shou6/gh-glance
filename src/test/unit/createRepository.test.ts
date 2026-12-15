import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import {
  buildCreateSteps,
  CreateOptions,
  CreateStep,
  parseCreateArgs,
  quoteArg,
  targetDirectory,
  toCommandLine,
  toDisplayName,
} from '../../tooling/createRepository';

// out/test/unit から見たプロジェクトルート
const ROOT = path.resolve(__dirname, '../../..');

const OPTIONS: CreateOptions = {
  name: 'foreman',
  displayName: 'Foreman for Claude Code',
  declarative: false,
};

const TARGET = path.join('D:', 'Projects', 'vscode-extensions', 'foreman');

/** 実行するコマンドの手順だけを、コマンド行の形で取り出す */
function commandLines(steps: CreateStep[]): string[] {
  return steps.flatMap((step) => (step.kind === 'run' ? [toCommandLine(step)] : []));
}

suite('toDisplayName', () => {
  test('ハイフン区切りの名前を、単語の頭を大文字にした表示名にする', () => {
    assert.strictEqual(toDisplayName('table-helper'), 'Table Helper');
    assert.strictEqual(toDisplayName('foreman'), 'Foreman');
    assert.strictEqual(toDisplayName('vscode-local-notifier2'), 'Vscode Local Notifier2');
  });
});

suite('parseCreateArgs', () => {
  test('名前だけなら、表示名は名前から作る', () => {
    assert.deepStrictEqual(parseCreateArgs(['table-helper']), {
      name: 'table-helper',
      displayName: 'Table Helper',
      declarative: false,
    });
  });

  test('表示名を渡せば、それを使う', () => {
    assert.deepStrictEqual(parseCreateArgs(['foreman', 'Foreman for Claude Code']), OPTIONS);
  });

  test('--declarative はどの位置にあっても受け付ける', () => {
    assert.strictEqual(parseCreateArgs(['--declarative', 'foo']).declarative, true);
    assert.strictEqual(parseCreateArgs(['foo', 'Foo', '--declarative']).declarative, true);
  });

  test('名前が無い、使えない形、引数が多すぎる、表示名が空なら例外にする', () => {
    for (const args of [[], ['Bad Name'], ['foo', 'Foo', 'extra'], ['foo', '  ']]) {
      assert.throws(() => parseCreateArgs(args), JSON.stringify(args));
    }
  });

  test('シェルで解釈が変わる文字を含む表示名は、実行する前に例外にする', () => {
    for (const displayName of ['Foo "Bar"', 'Foo & Bar', '100%', 'Foo | Bar', 'Hi!']) {
      assert.throws(() => parseCreateArgs(['foo', displayName]), displayName);
    }
  });
});

suite('quoteArg', () => {
  test('空白を含まない引数はそのまま返す', () => {
    assert.strictEqual(quoteArg('--depth'), '--depth');
    assert.strictEqual(quoteArg('shou6/foreman'), 'shou6/foreman');
  });

  test('空白を含む引数は二重引用符で囲む', () => {
    assert.strictEqual(quoteArg('Foreman for Claude Code'), '"Foreman for Claude Code"');
  });

  test('引用しても安全にならない文字を含む引数は例外にする', () => {
    for (const arg of ['a"b', 'a%b', 'a&b', 'a|b', 'a<b', 'a>b', 'a^b', 'a!b', 'a`b', 'a$b']) {
      assert.throws(() => quoteArg(arg), arg);
    }
  });
});

suite('targetDirectory', () => {
  test('テンプレートと同じ親フォルダにある vscode-extensions の下に作る', () => {
    const template = path.join('D:', 'Projects', 'repo-template-vscode-extensions');
    assert.strictEqual(targetDirectory(template, 'foreman'), TARGET);
  });
});

suite('buildCreateSteps', () => {
  test('README の使い方と同じ順で、clone から GitHub への push までを行う', () => {
    const lines = commandLines(buildCreateSteps(OPTIONS, TARGET));
    assert.deepStrictEqual(lines, [
      'gh repo view shou6/foreman',
      'git clone --depth 1 https://github.com/shou6/repo-template-vscode-extensions.git ' +
        quoteArg(TARGET),
      'npm install',
      'npm run init -- foreman "Foreman for Claude Code"',
      'npm install',
      'npm test',
      'git init -b main',
      'git add -A',
      'git commit -m "Initial commit"',
      'gh repo create shou6/foreman --private --source . --push',
    ]);
  });

  test('最初に GitHub の同名リポジトリを確かめ、あれば何も作らずに止める', () => {
    const [first] = buildCreateSteps(OPTIONS, TARGET);
    assert.strictEqual(first.kind, 'run');
    assert.strictEqual(first.kind === 'run' && first.abortIfSucceeds, true);
  });

  test('clone の直後に .git を消し、その後に初期化する（init は .git があると止まる）', () => {
    const steps = buildCreateSteps(OPTIONS, TARGET);
    const clone = steps.findIndex((s) => s.kind === 'run' && s.args[0] === 'clone');
    const remove = steps.findIndex((s) => s.kind === 'remove');
    const init = steps.findIndex((s) => s.kind === 'run' && s.args.includes('init'));
    assert.strictEqual(remove, clone + 1);
    assert.ok(remove < init);
    const step = steps[remove];
    assert.strictEqual(step.kind === 'remove' && step.path, path.join(TARGET, '.git'));
  });

  test('clone は親フォルダで、それ以降は新しいリポジトリの中で動かす', () => {
    const steps = buildCreateSteps(OPTIONS, TARGET);
    for (const step of steps) {
      if (step.kind !== 'run' || (step.command === 'gh' && step.args[1] === 'view')) {
        continue;
      }
      const expected = step.args[0] === 'clone' ? path.dirname(TARGET) : TARGET;
      assert.strictEqual(step.cwd, expected, toCommandLine(step));
    }
  });

  test('宣言だけの指定を init に渡す', () => {
    const lines = commandLines(buildCreateSteps({ ...OPTIONS, declarative: true }, TARGET));
    assert.ok(lines.includes('npm run init -- foreman "Foreman for Claude Code" --declarative'));
  });

  test('どの手順にも見出しがある', () => {
    for (const step of buildCreateSteps(OPTIONS, TARGET)) {
      assert.ok(step.title.trim() !== '', JSON.stringify(step));
    }
  });
});

suite('package.json: create スクリプト', () => {
  test('npm run create で scripts/create.js を実行する', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>;
    };
    assert.match(pkg.scripts?.create ?? '', /scripts\/create\.js/);
  });
});
