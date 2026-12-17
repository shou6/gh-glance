import * as assert from 'assert';
import {
  buildActionArgs,
  buildDraftArgs,
  buildEditArgs,
  buildDeleteReviewRequest,
  buildResolveThreadRequest,
  buildReviewThreadRequest,
  buildStartReviewRequest,
  buildSubmitReviewRequest,
  buildThreadReplyRequest,
  reviewEvent,
  buildTitleArgs,
} from '../../github/itemActions';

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

  test('レビューとしてのコメントは本文が要る', () => {
    assert.deepStrictEqual(buildActionArgs('reviewComment', pr, 'Looks good'), [
      'pr',
      'review',
      pr.url,
      '--comment',
      '--body',
      'Looks good',
    ]);
    assert.strictEqual(buildActionArgs('reviewComment', pr, ' '), undefined);
    assert.strictEqual(buildActionArgs('reviewComment', issue, 'x'), undefined);
  });

  test('閉じると開き直す', () => {
    assert.deepStrictEqual(buildActionArgs('close', issue, ''), ['issue', 'close', issue.url]);
    assert.deepStrictEqual(buildActionArgs('reopen', pr, ''), ['pr', 'reopen', pr.url]);
  });
});

suite('buildEditArgs', () => {
  test('選び直した結果との差を、足す引数と外す引数にする', () => {
    assert.deepStrictEqual(buildEditArgs(issue, 'labels', ['bug', 'docs'], ['docs', 'ui']), [
      'issue',
      'edit',
      issue.url,
      '--add-label',
      'ui',
      '--remove-label',
      'bug',
    ]);
    assert.deepStrictEqual(buildEditArgs(pr, 'assignees', [], ['alice', 'bob']), [
      'pr',
      'edit',
      pr.url,
      '--add-assignee',
      'alice',
      '--add-assignee',
      'bob',
    ]);
    assert.deepStrictEqual(buildEditArgs(pr, 'reviewers', ['carol'], []), [
      'pr',
      'edit',
      pr.url,
      '--remove-reviewer',
      'carol',
    ]);
  });

  test('変わっていない時と、Issue のレビュアーは何もしない', () => {
    assert.strictEqual(buildEditArgs(pr, 'labels', ['a', 'b'], ['b', 'a']), undefined);
    assert.strictEqual(buildEditArgs(issue, 'reviewers', [], ['alice']), undefined);
  });
});

suite('buildTitleArgs', () => {
  test('タイトルを前後の空白を除いて変える。空や同じ時は何もしない', () => {
    assert.deepStrictEqual(buildTitleArgs(pr, 'Old', '  New title '), [
      'pr',
      'edit',
      pr.url,
      '--title',
      'New title',
    ]);
    assert.strictEqual(buildTitleArgs(issue, 'Old', '   '), undefined);
    assert.strictEqual(buildTitleArgs(issue, 'Old', ' Old '), undefined);
  });
});

suite('buildDraftArgs', () => {
  test('ドラフトをレビュー可能にする、レビュー可能をドラフトに戻す', () => {
    assert.deepStrictEqual(buildDraftArgs(pr, false), ['pr', 'ready', pr.url]);
    assert.deepStrictEqual(buildDraftArgs(pr, true), ['pr', 'ready', pr.url, '--undo']);
    assert.strictEqual(buildDraftArgs(issue, true), undefined);
  });
});

suite('レビューのスレッドへの返信と解決', () => {
  test('返信はスレッドの ID と本文を変数で渡す', () => {
    const request = buildThreadReplyRequest('PRRT_1', 'Done');
    assert.deepStrictEqual(request.variables, { threadId: 'PRRT_1', body: 'Done' });
    assert.match(request.query, /addPullRequestReviewThreadReply/);
    assert.ok(!request.query.includes('PRRT_1'));
  });

  test('解決はスレッドの ID を変数で渡す', () => {
    const request = buildResolveThreadRequest('PRRT_1');
    assert.deepStrictEqual(request.variables, { threadId: 'PRRT_1' });
    assert.match(request.query, /resolveReviewThread/);
  });
});

suite('行へのコメント付きのレビュー', () => {
  test('レビューの操作を GitHub のイベントにする', () => {
    assert.strictEqual(reviewEvent('reviewComment'), 'COMMENT');
    assert.strictEqual(reviewEvent('approve'), 'APPROVE');
    assert.strictEqual(reviewEvent('requestChanges'), 'REQUEST_CHANGES');
  });

  test('保留中のレビューを作り、その ID を返させる', () => {
    const request = buildStartReviewRequest('PR_1');
    assert.deepStrictEqual(request.variables, { pullRequestId: 'PR_1' });
    assert.match(
      request.query,
      /addPullRequestReview\(input: \{ pullRequestId: \$pullRequestId \}\)/
    );
    assert.match(request.query, /pullRequestReview \{ id \}/);
  });

  test('行へのコメントは、パス、行、左右、本文を変数で渡す。行は数値', () => {
    const request = buildReviewThreadRequest('PRR_1', {
      id: 1,
      path: 'src/a.ts',
      side: 'LEFT',
      line: 7,
      body: 'Why?',
    });
    assert.deepStrictEqual(request.variables, {
      reviewId: 'PRR_1',
      path: 'src/a.ts',
      line: 7,
      side: 'LEFT',
      body: 'Why?',
    });
    assert.match(request.query, /addPullRequestReviewThread/);
    assert.match(request.query, /\$side: DiffSide!/);
    assert.ok(!request.query.includes('Why?'));
  });

  test('送る時はイベントと本文を、取り消す時は ID を渡す', () => {
    const submit = buildSubmitReviewRequest('PRR_1', 'APPROVE', 'LGTM');
    assert.deepStrictEqual(submit.variables, { reviewId: 'PRR_1', event: 'APPROVE', body: 'LGTM' });
    assert.match(submit.query, /submitPullRequestReview/);
    assert.match(submit.query, /\$event: PullRequestReviewEvent!/);
    const remove = buildDeleteReviewRequest('PRR_1');
    assert.deepStrictEqual(remove.variables, { reviewId: 'PRR_1' });
    assert.match(remove.query, /deletePullRequestReview/);
  });
});
