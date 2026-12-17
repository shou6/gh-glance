import * as assert from 'assert';
import { diffDashboards } from '../../notify/diff';
import { categories, issue, pr } from '../support/items';

suite('diffDashboards', () => {
  test('前回の結果が無い（初回の読み込み）時は通知しない', () => {
    assert.deepStrictEqual(diffDashboards(undefined, categories({ reviewRequests: [pr()] })), []);
  });

  test('新しいレビュー依頼', () => {
    const next = categories({ reviewRequests: [pr(), pr({ url: 'u2', number: 13 })] });
    const events = diffDashboards(categories({ reviewRequests: [pr()] }), next);
    assert.deepStrictEqual(
      events.map((e) => [e.type, e.item.number]),
      [['reviewRequested', 13]]
    );
  });

  test('新しくアサインされた Issue と PR。自分で作って自分にアサインしたものは除く', () => {
    const mine = issue({ url: 'mine', number: 7 });
    const next = categories({
      assignedIssues: [issue(), mine],
      assignedPullRequests: [pr()],
      createdIssues: [mine],
    });
    const events = diffDashboards(categories({}), next);
    assert.deepStrictEqual(
      events.map((e) => [e.type, e.item.number]),
      [
        ['assigned', 12],
        ['assigned', 5],
      ]
    );
  });

  test('自分の PR の CI が失敗に変わった、承認された、変更を求められた', () => {
    const a = pr({ url: 'a', number: 1, checkState: 'PENDING' });
    const b = pr({ url: 'b', number: 2, reviewState: 'waiting' });
    const c = pr({ url: 'c', number: 3, reviewState: 'noReviewer' });
    const prev = categories({ createdPullRequests: [a, b, c] });
    const next = categories({
      createdPullRequests: [
        { ...a, checkState: 'FAILURE' },
        { ...b, reviewState: 'approved' },
        { ...c, reviewState: 'changesRequested' },
      ],
    });
    assert.deepStrictEqual(
      diffDashboards(prev, next).map((e) => [e.type, e.item.number]),
      [
        ['checksFailed', 1],
        ['approved', 2],
        ['changesRequested', 3],
      ]
    );
  });

  test('自分の PR にコメントだけのレビューが付いた', () => {
    const a = pr({ url: 'a', number: 1, reviewState: 'waiting' });
    const next = categories({ createdPullRequests: [{ ...a, reviewState: 'commented' }] });
    assert.deepStrictEqual(
      diffDashboards(categories({ createdPullRequests: [a] }), next).map((e) => [
        e.type,
        e.item.number,
      ]),
      [['commented', 1]]
    );
  });

  test('前回から状態が変わっていなければ通知しない。新しく作った PR の状態も通知しない', () => {
    const failing = pr({ url: 'a', checkState: 'FAILURE', reviewState: 'approved' });
    const prev = categories({ createdPullRequests: [failing] });
    const next = categories({
      createdPullRequests: [failing, pr({ url: 'new', checkState: 'FAILURE' })],
    });
    assert.deepStrictEqual(diffDashboards(prev, next), []);
  });

  test('新しくメンションされた PR と Issue。レビューした PR の増減は通知しない', () => {
    const prev = categories({ mentionedIssues: [issue()] });
    const next = categories({
      mentionedIssues: [issue(), issue({ url: 'i2', number: 6 })],
      mentionedPullRequests: [pr()],
      reviewedPullRequests: [pr({ url: 'r', number: 20 })],
    });
    assert.deepStrictEqual(
      diffDashboards(prev, next).map((e) => [e.type, e.item.number]),
      [
        ['mentioned', 12],
        ['mentioned', 6],
      ]
    );
  });

  test('ERROR から FAILURE への変化は、失敗のままなので通知しない', () => {
    const prev = categories({ createdPullRequests: [pr({ checkState: 'ERROR' })] });
    const next = categories({ createdPullRequests: [pr({ checkState: 'FAILURE' })] });
    assert.deepStrictEqual(diffDashboards(prev, next), []);
  });
});
