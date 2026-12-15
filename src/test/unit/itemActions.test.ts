import * as assert from 'assert';
import { buildActionArgs } from '../../github/itemActions';

const issue = { kind: 'issue' as const, url: 'https://github.com/acme/web/issues/5' };
const pr = { kind: 'pullRequest' as const, url: 'https://github.com/acme/web/pull/12' };

suite('buildActionArgs', () => {
  test('コメントは Issue と PR で gh のサブコマンドを分け、本文は 1 つの引数で渡す', () => {
    assert.deepStrictEqual(buildActionArgs('comment', issue, 'Thanks; rm -rf /'), [
      'issue',
      'comment',
      issue.url,
      '--body',
      'Thanks; rm -rf /',
    ]);
    assert.deepStrictEqual(buildActionArgs('comment', pr, 'LGTM'), [
      'pr',
      'comment',
      pr.url,
      '--body',
      'LGTM',
    ]);
  });

  test('本文が空のコメントと変更の要求は行わない', () => {
    assert.strictEqual(buildActionArgs('comment', pr, '  \n'), undefined);
    assert.strictEqual(buildActionArgs('requestChanges', pr, ''), undefined);
  });

  test('承認は本文が無くてもよく、あれば添える', () => {
    assert.deepStrictEqual(buildActionArgs('approve', pr, ''), [
      'pr',
      'review',
      pr.url,
      '--approve',
    ]);
    assert.deepStrictEqual(buildActionArgs('approve', pr, 'Nice'), [
      'pr',
      'review',
      pr.url,
      '--approve',
      '--body',
      'Nice',
    ]);
    assert.deepStrictEqual(buildActionArgs('requestChanges', pr, 'Fix'), [
      'pr',
      'review',
      pr.url,
      '--request-changes',
      '--body',
      'Fix',
    ]);
  });

  test('マージは方法ごとに引数を分ける', () => {
    assert.deepStrictEqual(buildActionArgs('merge', pr, ''), ['pr', 'merge', pr.url, '--merge']);
    assert.deepStrictEqual(buildActionArgs('squash', pr, ''), ['pr', 'merge', pr.url, '--squash']);
    assert.deepStrictEqual(buildActionArgs('rebase', pr, ''), ['pr', 'merge', pr.url, '--rebase']);
  });

  test('Issue にレビューとマージはできない', () => {
    for (const action of ['approve', 'requestChanges', 'merge', 'squash', 'rebase'] as const) {
      assert.strictEqual(buildActionArgs(action, issue, 'x'), undefined, action);
    }
  });

  test('閉じると開き直す', () => {
    assert.deepStrictEqual(buildActionArgs('close', issue, ''), ['issue', 'close', issue.url]);
    assert.deepStrictEqual(buildActionArgs('reopen', pr, ''), ['pr', 'reopen', pr.url]);
  });
});
