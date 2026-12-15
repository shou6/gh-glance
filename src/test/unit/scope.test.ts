import * as assert from 'assert';
import {
  isSingleRepository,
  normalizeScopeMode,
  repoQualifiers,
  resolveScope,
} from '../../dashboard/scope';

const wx = { host: 'github.com', nameWithOwner: 'shou6/wx-netkeiba' };
const upstream = { host: 'github.com', nameWithOwner: 'acme/wx-netkeiba' };
const ghe = { host: 'ghe.example.com', nameWithOwner: 'team/api' };

suite('normalizeScopeMode', () => {
  test('保存された値が all の時だけすべてにし、それ以外は開いているリポジトリにする', () => {
    assert.strictEqual(normalizeScopeMode('all'), 'all');
    assert.strictEqual(normalizeScopeMode('workspace'), 'workspace');
    assert.strictEqual(normalizeScopeMode(undefined), 'workspace');
    assert.strictEqual(normalizeScopeMode('other'), 'workspace');
  });
});

suite('resolveScope', () => {
  test('すべてを選んでいる時は絞らない', () => {
    assert.strictEqual(resolveScope('all', [wx], ['github.com']), undefined);
  });

  test('開いているリポジトリを、ホストごとに重複なしでまとめる', () => {
    const scope = resolveScope(
      'workspace',
      [wx, upstream, wx, ghe],
      ['github.com', 'ghe.example.com']
    );
    assert.deepStrictEqual(
      scope,
      new Map([
        ['github.com', ['shou6/wx-netkeiba', 'acme/wx-netkeiba']],
        ['ghe.example.com', ['team/api']],
      ])
    );
  });

  test('設定のホストに無いリポジトリは使わない', () => {
    const scope = resolveScope('workspace', [wx, ghe], ['github.com']);
    assert.deepStrictEqual(scope, new Map([['github.com', ['shou6/wx-netkeiba']]]));
  });

  test('フォルダーを開いていない、または GitHub のリポジトリが無い時は絞らない', () => {
    assert.strictEqual(resolveScope('workspace', [], ['github.com']), undefined);
    assert.strictEqual(resolveScope('workspace', [ghe], ['github.com']), undefined);
  });
});

suite('isSingleRepository', () => {
  test('絞り込み先がちょうど 1 つの時だけ真にする', () => {
    assert.strictEqual(isSingleRepository(undefined), false);
    assert.strictEqual(isSingleRepository(new Map([['github.com', ['shou6/wx-netkeiba']]])), true);
    assert.strictEqual(
      isSingleRepository(new Map([['github.com', ['shou6/wx-netkeiba', 'acme/wx-netkeiba']]])),
      false
    );
    assert.strictEqual(
      isSingleRepository(
        new Map([
          ['github.com', ['shou6/wx-netkeiba']],
          ['ghe.example.com', ['team/api']],
        ])
      ),
      false
    );
  });
});

suite('repoQualifiers', () => {
  test('リポジトリごとに repo: の条件を並べる（GitHub の検索ではいずれかに一致）', () => {
    assert.strictEqual(
      repoQualifiers(['shou6/wx-netkeiba', 'acme/wx-netkeiba']),
      'repo:shou6/wx-netkeiba repo:acme/wx-netkeiba'
    );
  });
});
