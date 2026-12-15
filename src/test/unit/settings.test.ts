import * as assert from 'assert';
import { normalizeHosts, normalizeMaxItems, normalizeRefreshMinutes } from '../../settings';

suite('normalizeHosts', () => {
  test('未設定や空なら github.com', () => {
    assert.deepStrictEqual(normalizeHosts(undefined), ['github.com']);
    assert.deepStrictEqual(normalizeHosts([]), ['github.com']);
    assert.deepStrictEqual(normalizeHosts(['  ']), ['github.com']);
  });

  test('前後の空白、https://、末尾の / を除き、重複をまとめる', () => {
    assert.deepStrictEqual(
      normalizeHosts([' https://GHE.example.com/ ', 'github.com', 'ghe.example.com', 42]),
      ['ghe.example.com', 'github.com']
    );
  });
});

suite('normalizeRefreshMinutes', () => {
  test('0 は自動更新しない。1 分未満や不正な値は既定の 5 分', () => {
    assert.strictEqual(normalizeRefreshMinutes(0), 0);
    assert.strictEqual(normalizeRefreshMinutes(0.5), 5);
    assert.strictEqual(normalizeRefreshMinutes('x'), 5);
    assert.strictEqual(normalizeRefreshMinutes(15), 15);
  });
});

suite('normalizeMaxItems', () => {
  test('1〜100 に収める（GitHub の検索は 1 回 100 件まで）', () => {
    assert.strictEqual(normalizeMaxItems(0), 1);
    assert.strictEqual(normalizeMaxItems(500), 100);
    assert.strictEqual(normalizeMaxItems(30.7), 30);
    assert.strictEqual(normalizeMaxItems(undefined), 30);
  });
});
