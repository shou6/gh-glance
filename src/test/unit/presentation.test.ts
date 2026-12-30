import * as assert from 'assert';
import {
  buildCheckoutCommand,
  categoryDescription,
  categoryLabel,
  categoriesForView,
  categoryExpanded,
  formatRelativeTime,
  itemDescription,
  itemIcon,
  itemTooltip,
  notificationMessage,
  reviewGroupLabel,
  reviewGroups,
  summarize,
} from '../../view/presentation';
import { categories, issue, pr } from '../support/items';

/** 翻訳はせず、{0} などの差し込みだけを行う。vscode.l10n.t の代わりに渡す */
function t(message: string, ...args: (string | number)[]): string {
  return message.replace(/\{(\d+)\}/g, (_, index: string) => String(args[Number(index)] ?? ''));
}

const NOW = new Date('2026-12-15T12:00:00Z');

suite('categoryLabel / categoryDescription', () => {
  test('一覧の名前', () => {
    assert.strictEqual(categoryLabel(t, 'reviewRequests'), 'Review Requests');
    assert.strictEqual(categoryLabel(t, 'assignedIssues'), 'Assigned Issues');
    assert.strictEqual(categoryLabel(t, 'reviewedPullRequests'), 'Reviewed Pull Requests');
    assert.strictEqual(categoryLabel(t, 'mentionedPullRequests'), 'Mentioned Pull Requests');
    assert.strictEqual(categoryLabel(t, 'mentionedIssues'), 'Mentioned Issues');
  });

  test('件数。表示しきれない時は、表示数と総数を並べる', () => {
    assert.strictEqual(
      categoryDescription({ id: 'createdIssues', items: [issue()], totalCount: 1 }),
      '1'
    );
    assert.strictEqual(
      categoryDescription({ id: 'createdIssues', items: [issue()], totalCount: 140 }),
      '1 / 140'
    );
  });
});

suite('itemDescription', () => {
  test('Issue はリポジトリと番号、更新日時', () => {
    assert.strictEqual(itemDescription(t, issue(), NOW), 'acme/web#5 · 14d ago');
  });

  test('PR はレビューと CI の状態を足す', () => {
    const item = pr({
      reviewState: 'approved',
      checkState: 'FAILURE',
      updatedAt: '2026-12-15T09:00:00Z',
    });
    assert.strictEqual(
      itemDescription(t, item, NOW),
      'acme/web#12 · Approved · CI failed · 3h ago'
    );
  });

  test('ドラフトと競合を示す', () => {
    const item = pr({ isDraft: true, mergeable: 'CONFLICTING', updatedAt: '2026-12-15T11:59:30Z' });
    assert.strictEqual(itemDescription(t, item, NOW), 'acme/web#12 · Draft · Conflicts · just now');
  });

  test('変更の要求を示す。reviewDecision が無くても reviewState で判定する', () => {
    const item = pr({ reviewState: 'changesRequested', updatedAt: '2026-12-15T09:00:00Z' });
    assert.strictEqual(itemDescription(t, item, NOW), 'acme/web#12 · Changes requested · 3h ago');
  });

  test('コメントだけのレビューを受けたことを示す', () => {
    const item = pr({ reviewState: 'commented', updatedAt: '2026-12-15T09:00:00Z' });
    assert.strictEqual(itemDescription(t, item, NOW), 'acme/web#12 · Review comments · 3h ago');
  });

  test('依頼先を出す指定の時は、レビュー待ちの PR に依頼先を並べる', () => {
    const item = pr({
      reviewState: 'waiting',
      pendingReviewers: ['bob', '@acme/core'],
      updatedAt: '2026-12-15T09:00:00Z',
    });
    assert.strictEqual(
      itemDescription(t, item, NOW, { showPendingReviewers: true }),
      'acme/web#12 · bob, @acme/core · 3h ago'
    );
    assert.strictEqual(itemDescription(t, item, NOW), 'acme/web#12 · 3h ago');
  });

  test('リポジトリを省く時は番号だけにする', () => {
    assert.strictEqual(itemDescription(t, issue(), NOW, { hideRepository: true }), '#5 · 14d ago');
  });
});

suite('categoriesForView', () => {
  test('PR の一覧にはレビュー依頼と PR の 5 つ、Issue の一覧には Issue の 3 つを出す', () => {
    const all = categories({});
    assert.deepStrictEqual(
      categoriesForView('pullRequests', all).map((c) => c.id),
      [
        'reviewRequests',
        'createdPullRequests',
        'assignedPullRequests',
        'reviewedPullRequests',
        'mentionedPullRequests',
      ]
    );
    assert.deepStrictEqual(
      categoriesForView('issues', all).map((c) => c.id),
      ['createdIssues', 'assignedIssues', 'mentionedIssues']
    );
  });
});

suite('categoryExpanded', () => {
  test('PR の一覧は開き、古いものが溜まりやすい Issue の一覧は既定で閉じる', () => {
    assert.strictEqual(categoryExpanded('reviewRequests'), true);
    assert.strictEqual(categoryExpanded('createdPullRequests'), true);
    assert.strictEqual(categoryExpanded('mentionedPullRequests'), true);
    assert.strictEqual(categoryExpanded('createdIssues'), false);
    assert.strictEqual(categoryExpanded('assignedIssues'), false);
    assert.strictEqual(categoryExpanded('mentionedIssues'), false);
  });
});

suite('reviewGroups', () => {
  test('対応が必要（変更の要求とコメント）、レビュー待ち、承認済み、レビュアー未設定の順に分け、空の分類は出さない', () => {
    const groups = reviewGroups([
      pr({ url: 'a', reviewState: 'approved' }),
      pr({ url: 'b', reviewState: 'waiting' }),
      pr({ url: 'c', reviewState: 'changesRequested' }),
      pr({ url: 'd', reviewState: 'waiting' }),
      pr({ url: 'e', reviewState: 'commented' }),
    ]);
    assert.deepStrictEqual(
      groups.map((g) => [g.id, g.items.map((item) => item.url)]),
      [
        ['needsAction', ['c', 'e']],
        ['waiting', ['b', 'd']],
        ['approved', ['a']],
      ]
    );
  });

  test('CI の失敗と競合は、レビューの状態に関わらず対応が必要にする', () => {
    const groups = reviewGroups([
      pr({ url: 'a', reviewState: 'approved', checkState: 'FAILURE' }),
      pr({ url: 'b', reviewState: 'waiting', checkState: 'ERROR' }),
      pr({ url: 'c', reviewState: 'waiting', mergeable: 'CONFLICTING' }),
      pr({ url: 'd', mergeable: 'CONFLICTING' }),
    ]);
    assert.deepStrictEqual(
      groups.map((g) => [g.id, g.items.map((item) => item.url)]),
      [['needsAction', ['a', 'b', 'c', 'd']]]
    );
  });

  test('CI の実行中、競合を判定できていない PR、ドラフトの CI の失敗と競合は、対応が必要にしない', () => {
    const groups = reviewGroups([
      pr({ url: 'a', reviewState: 'approved', checkState: 'SUCCESS', mergeable: 'MERGEABLE' }),
      pr({ url: 'b', reviewState: 'waiting', checkState: 'PENDING', mergeable: 'UNKNOWN' }),
      pr({ url: 'c', reviewState: 'waiting', isDraft: true, checkState: 'FAILURE' }),
      pr({ url: 'd', isDraft: true, mergeable: 'CONFLICTING' }),
    ]);
    assert.deepStrictEqual(
      groups.map((g) => [g.id, g.items.map((item) => item.url)]),
      [
        ['waiting', ['b', 'c']],
        ['approved', ['a']],
        ['noReviewer', ['d']],
      ]
    );
  });

  test('ドラフトでも、レビューが付けば対応が必要にする', () => {
    assert.deepStrictEqual(
      reviewGroups([pr({ isDraft: true, reviewState: 'changesRequested' })]).map((g) => g.id),
      ['needsAction']
    );
  });

  test('状態の無い項目はレビュアー未設定にする', () => {
    assert.deepStrictEqual(
      reviewGroups([pr()]).map((g) => g.id),
      ['noReviewer']
    );
  });

  test('小分類の名前', () => {
    assert.strictEqual(reviewGroupLabel(t, 'needsAction'), 'Needs Your Action');
    assert.strictEqual(reviewGroupLabel(t, 'waiting'), 'Waiting for Review');
    assert.strictEqual(reviewGroupLabel(t, 'approved'), 'Approved');
    assert.strictEqual(reviewGroupLabel(t, 'noReviewer'), 'No Reviewers');
  });
});

suite('itemIcon', () => {
  test('Issue は緑の issues', () => {
    assert.deepStrictEqual(itemIcon(issue()), { id: 'issues', color: 'charts.green' });
  });

  test('ドラフトは色なし', () => {
    assert.deepStrictEqual(itemIcon(pr({ isDraft: true, checkState: 'FAILURE' })), {
      id: 'git-pull-request-draft',
    });
  });

  test('CI の失敗と競合は赤、変更の要求は橙、CI の実行中は黄、承認済みは緑', () => {
    assert.strictEqual(
      itemIcon(pr({ checkState: 'ERROR', reviewState: 'approved' })).color,
      'charts.red'
    );
    assert.strictEqual(itemIcon(pr({ mergeable: 'CONFLICTING' })).color, 'charts.red');
    assert.strictEqual(itemIcon(pr({ reviewState: 'changesRequested' })).color, 'charts.orange');
    assert.strictEqual(itemIcon(pr({ reviewState: 'commented' })).color, 'charts.orange');
    assert.strictEqual(itemIcon(pr({ checkState: 'PENDING' })).color, 'charts.yellow');
    assert.strictEqual(
      itemIcon(pr({ reviewState: 'approved', checkState: 'SUCCESS' })).color,
      'charts.green'
    );
    assert.strictEqual(itemIcon(pr()).color, undefined);
  });
});

suite('itemTooltip', () => {
  test('タイトル、作者、ラベル、状態を Markdown で並べる', () => {
    const text = itemTooltip(
      t,
      pr({
        labels: ['bug', 'ui'],
        reviewState: 'waiting',
        pendingReviewers: ['bob', '@acme/core'],
        checkState: 'SUCCESS',
        commentCount: 2,
      }),
      NOW
    );
    assert.match(text, /^\*\*Add search\*\* {2}\n/);
    assert.match(text, /acme\/web#12 by @alice/);
    assert.match(text, /Review: Waiting for review/);
    assert.match(text, /Reviewers: bob, @acme\/core/);
    assert.match(text, /Checks: Passed/);
    assert.match(text, /Labels: `bug` `ui`/);
    assert.match(text, /Comments: 2/);
  });

  test('タイトルの Markdown 記号はそのまま表示されるようにする', () => {
    assert.match(
      itemTooltip(t, issue({ title: 'Fix *bold* [link]' }), NOW),
      /\\\*bold\\\* \\\[link\\\]/
    );
  });
});

suite('formatRelativeTime', () => {
  test('分、時間、日で表す', () => {
    assert.strictEqual(formatRelativeTime(t, '2026-12-15T11:58:00Z', NOW), '2m ago');
    assert.strictEqual(formatRelativeTime(t, '2026-12-14T11:00:00Z', NOW), '1d ago');
  });

  test('読めない日時は空', () => {
    assert.strictEqual(formatRelativeTime(t, 'nope', NOW), '');
  });
});

suite('buildCheckoutCommand', () => {
  test('PR の URL から gh pr checkout のコマンドを作る', () => {
    assert.strictEqual(
      buildCheckoutCommand('https://github.com/acme/web/pull/12'),
      'gh pr checkout https://github.com/acme/web/pull/12'
    );
  });

  test('PR でない URL や、シェルの記号を含む URL は受け付けない', () => {
    assert.strictEqual(buildCheckoutCommand('https://github.com/acme/web/issues/5'), undefined);
    assert.strictEqual(
      buildCheckoutCommand('https://github.com/acme/web/pull/1;rm -rf ~'),
      undefined
    );
    assert.strictEqual(buildCheckoutCommand('https://x.com/a/b/pull/1 && echo'), undefined);
  });
});

suite('notificationMessage', () => {
  test('変化の種類ごとの文面', () => {
    assert.strictEqual(
      notificationMessage(t, { type: 'reviewRequested', item: pr() }),
      'Review requested: acme/web#12 Add search'
    );
    assert.strictEqual(
      notificationMessage(t, { type: 'checksFailed', item: pr() }),
      'CI failed: acme/web#12 Add search'
    );
    assert.strictEqual(
      notificationMessage(t, { type: 'assigned', item: issue() }),
      'Assigned to you: acme/web#5 Crash on start'
    );
    assert.strictEqual(
      notificationMessage(t, { type: 'mentioned', item: issue() }),
      'Mentioned you: acme/web#5 Crash on start'
    );
    assert.strictEqual(
      notificationMessage(t, { type: 'commented', item: pr() }),
      'Review comments: acme/web#12 Add search'
    );
  });
});

suite('summarize', () => {
  test('レビュー依頼の数と、対応が要る自分の PR の数', () => {
    const summary = summarize(
      categories({
        reviewRequests: [pr(), pr({ url: 'b' })],
        createdPullRequests: [
          pr({ url: 'x', checkState: 'FAILURE' }),
          pr({ url: 'y', reviewState: 'changesRequested' }),
          pr({ url: 'y2', reviewState: 'commented' }),
          pr({ url: 'z', mergeable: 'CONFLICTING' }),
          pr({ url: 'ok', reviewState: 'approved', checkState: 'SUCCESS' }),
          pr({ url: 'draft', isDraft: true, checkState: 'FAILURE' }),
        ],
      })
    );
    assert.deepStrictEqual(summary, { reviewRequests: 2, needsAttention: 4 });
  });

  test('レビュー依頼の数は、表示しきれない分も含めた総数', () => {
    const result = categories({ reviewRequests: [pr()] });
    result[0].totalCount = 150;
    assert.strictEqual(summarize(result).reviewRequests, 150);
  });
});
