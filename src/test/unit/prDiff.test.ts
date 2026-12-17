import * as assert from 'assert';
import { commentTarget, findDiffLine, parseDiffHunk, parseUnifiedDiff } from '../../github/prDiff';

const MODIFIED = [
  'diff --git a/src/todo.js b/src/todo.js',
  'index ca416d1..a0e0687 100644',
  '--- a/src/todo.js',
  '+++ b/src/todo.js',
  '@@ -10,4 +10,5 @@ function createTodo(title) {',
  ' const a = 1;',
  '-return title;',
  '+return title.trim();',
  '+// trimmed',
  ' }',
  '\\ No newline at end of file',
  '@@ -30,2 +31,2 @@',
  '-old',
  '+new',
  ' end',
].join('\n');

suite('parseUnifiedDiff', () => {
  test('ファイルごとに、ハンクと行の種類、新旧の行番号、増減の数を読む', () => {
    const [file] = parseUnifiedDiff(MODIFIED);
    assert.strictEqual(file.path, 'src/todo.js');
    assert.strictEqual(file.status, 'modified');
    assert.strictEqual(file.binary, false);
    assert.strictEqual(file.additions, 3);
    assert.strictEqual(file.deletions, 2);
    assert.strictEqual(file.hunks.length, 2);
    assert.strictEqual(file.hunks[0].header, '@@ -10,4 +10,5 @@ function createTodo(title) {');
    assert.deepStrictEqual(file.hunks[0].lines, [
      { kind: 'context', text: 'const a = 1;', oldLine: 10, newLine: 10 },
      { kind: 'del', text: 'return title;', oldLine: 11 },
      { kind: 'add', text: 'return title.trim();', newLine: 11 },
      { kind: 'add', text: '// trimmed', newLine: 12 },
      { kind: 'context', text: '}', oldLine: 12, newLine: 13 },
    ]);
    assert.deepStrictEqual(file.hunks[1].lines[0], { kind: 'del', text: 'old', oldLine: 30 });
    assert.deepStrictEqual(file.hunks[1].lines[1], { kind: 'add', text: 'new', newLine: 31 });
  });

  test('追加、削除、名前の変更、バイナリのファイルを見分ける', () => {
    const text = [
      'diff --git a/new.txt b/new.txt',
      'new file mode 100644',
      'index 0000000..e69de29',
      '--- /dev/null',
      '+++ b/new.txt',
      '@@ -0,0 +1 @@',
      '+hello',
      'diff --git a/gone.txt b/gone.txt',
      'deleted file mode 100644',
      '--- a/gone.txt',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-bye',
      'diff --git a/old name.txt b/new name.txt',
      'similarity index 100%',
      'rename from old name.txt',
      'rename to new name.txt',
      'diff --git a/logo.png b/logo.png',
      'index 1111111..2222222 100644',
      'Binary files a/logo.png and b/logo.png differ',
    ].join('\n');
    const files = parseUnifiedDiff(text);
    assert.deepStrictEqual(
      files.map((f) => [f.path, f.status, f.oldPath, f.binary, f.hunks.length]),
      [
        ['new.txt', 'added', undefined, false, 1],
        ['gone.txt', 'deleted', undefined, false, 1],
        ['new name.txt', 'renamed', 'old name.txt', false, 0],
        ['logo.png', 'modified', undefined, true, 0],
      ]
    );
    assert.deepStrictEqual(files[0].hunks[0].lines, [{ kind: 'add', text: 'hello', newLine: 1 }]);
    assert.deepStrictEqual(files[1].hunks[0].lines, [{ kind: 'del', text: 'bye', oldLine: 1 }]);
  });

  test('git が引用符で囲んだパス（日本語などの 8 進数のエスケープ）を戻す', () => {
    const text = [
      'diff --git "a/\\346\\226\\207\\346\\233\\270.md" "b/\\346\\226\\207\\346\\233\\270.md"',
      '--- "a/\\346\\226\\207\\346\\233\\270.md"',
      '+++ "b/\\346\\226\\207\\346\\233\\270.md"',
      '@@ -1 +1 @@',
      '-a',
      '+b',
    ].join('\n');
    assert.strictEqual(parseUnifiedDiff(text)[0].path, '文書.md');
  });

  test('CRLF の改行と空の入力も読める', () => {
    assert.deepStrictEqual(parseUnifiedDiff(''), []);
    const [file] = parseUnifiedDiff(MODIFIED.replace(/\n/g, '\r\n'));
    assert.strictEqual(file.hunks[0].lines[1].text, 'return title;');
  });
});

suite('parseDiffHunk', () => {
  test('レビューのコメントの diffHunk（ハンク 1 つ）を、行番号付きで読む', () => {
    const lines = parseDiffHunk('@@ -21,3 +21,4 @@ test(\n   const b = 1;\n+\n+test(x)');
    assert.deepStrictEqual(lines, [
      { kind: 'context', text: '  const b = 1;', oldLine: 21, newLine: 21 },
      { kind: 'add', text: '', newLine: 22 },
      { kind: 'add', text: 'test(x)', newLine: 23 },
    ]);
  });

  test('読めない diffHunk は空', () => {
    assert.deepStrictEqual(parseDiffHunk(''), []);
    assert.deepStrictEqual(parseDiffHunk('no header'), []);
  });
});

suite('commentTarget / findDiffLine', () => {
  test('削除した行は左（旧）、それ以外は右（新）の行番号にコメントする', () => {
    const [file] = parseUnifiedDiff(MODIFIED);
    const [context, del, add] = file.hunks[0].lines;
    assert.deepStrictEqual(commentTarget(context), { side: 'RIGHT', line: 10 });
    assert.deepStrictEqual(commentTarget(del), { side: 'LEFT', line: 11 });
    assert.deepStrictEqual(commentTarget(add), { side: 'RIGHT', line: 11 });
  });

  test('差分にある行だけを見つける。ハンクの外の行は無い', () => {
    const [file] = parseUnifiedDiff(MODIFIED);
    assert.strictEqual(findDiffLine(file, 'RIGHT', 12)?.text, '// trimmed');
    assert.strictEqual(findDiffLine(file, 'LEFT', 11)?.text, 'return title;');
    assert.strictEqual(findDiffLine(file, 'LEFT', 12)?.text, '}');
    assert.strictEqual(findDiffLine(file, 'RIGHT', 20), undefined);
  });
});
