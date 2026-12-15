import * as assert from 'assert';
import {
  buildCheckoutCommand,
  categoryDescription,
  categoryLabel,
  categoriesForView,
  formatRelativeTime,
  itemDescription,
  itemIcon,
  itemTooltip,
  notificationMessage,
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
      reviewDecision: 'APPROVED',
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

  test('リポジトリを省く時は番号だけにする', () => {
    assert.strictEqual(itemDescription(t, issue(), NOW, { hideRepository: true }), '#5 · 14d ago');
  });
});

suite('categoriesForView', () => {
  test('PR の一覧にはレビュー依頼と PR の 3 つ、Issue の一覧には Issue の 2 つを出す', () => {
    const all = categories({});
    assert.deepStrictEqual(
      categoriesForView('pullRequests', all).map((c) => c.id),
      ['reviewRequests', 'createdPullRequests', 'assignedPullRequests']
    );
    assert.deepStrictEqual(
      categoriesForView('issues', all).map((c) => c.id),
      ['createdIssues', 'assignedIssues']
    );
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
      itemIcon(pr({ checkState: 'ERROR', reviewDecision: 'APPROVED' })).color,
      'charts.red'
    );
    assert.strictEqual(itemIcon(pr({ mergeable: 'CONFLICTING' })).color, 'charts.red');
    assert.strictEqual(
      itemIcon(pr({ reviewDecision: 'CHANGES_REQUESTED' })).color,
      'charts.orange'
    );
    assert.strictEqual(itemIcon(pr({ checkState: 'PENDING' })).color, 'charts.yellow');
    assert.strictEqual(
      itemIcon(pr({ reviewDecision: 'APPROVED', checkState: 'SUCCESS' })).color,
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
        reviewDecision: 'REVIEW_REQUIRED',
        checkState: 'SUCCESS',
        commentCount: 2,
      }),
      NOW
    );
    assert.match(text, /^\*\*Add search\*\* {2}\n/);
    assert.match(text, /acme\/web#12 by @alice/);
    assert.match(text, /Review: Review required/);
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
  });
});

suite('summarize', () => {
  test('レビュー依頼の数と、対応が要る自分の PR の数', () => {
    const summary = summarize(
      categories({
        reviewRequests: [pr(), pr({ url: 'b' })],
        createdPullRequests: [
          pr({ url: 'x', checkState: 'FAILURE' }),
          pr({ url: 'y', reviewDecision: 'CHANGES_REQUESTED' }),
          pr({ url: 'z', mergeable: 'CONFLICTING' }),
          pr({ url: 'ok', reviewDecision: 'APPROVED', checkState: 'SUCCESS' }),
          pr({ url: 'draft', isDraft: true, checkState: 'FAILURE' }),
        ],
      })
    );
    assert.deepStrictEqual(summary, { reviewRequests: 2, needsAttention: 3 });
  });

  test('レビュー依頼の数は、表示しきれない分も含めた総数', () => {
    const result = categories({ reviewRequests: [pr()] });
    result[0].totalCount = 150;
    assert.strictEqual(summarize(result).reviewRequests, 150);
  });
});
