import * as assert from 'assert';
import type { ItemDetail } from '../../github/itemDetail';
import { PanelActions, renderDetailHtml, renderMessageHtml } from '../../view/detailHtml';

function t(message: string, ...args: (string | number)[]): string {
  return message.replace(/\{(\d+)\}/g, (_, index: string) => String(args[Number(index)] ?? ''));
}

const context = {
  nonce: 'abc123',
  cspSource: 'vscode-resource:',
  now: new Date('2026-12-15T12:00:00Z'),
};
const NONE: PanelActions = { comment: false, review: false, merge: false, closeReopen: false };
const ALL: PanelActions = { comment: true, review: true, merge: true, closeReopen: true };

function detail(overrides: Partial<ItemDetail> = {}): ItemDetail {
  return {
    kind: 'pullRequest',
    number: 12,
    title: 'Add search',
    url: 'https://github.com/acme/web/pull/12',
    repository: 'acme/web',
    state: 'OPEN',
    author: 'alice',
    createdAt: '2026-12-01T00:00:00Z',
    bodyHtml: '<p>Body <strong>here</strong></p>',
    labels: [],
    viewerDidAuthor: false,
    isDraft: false,
    comments: [],
    reviews: [],
    unresolvedThreads: [],
    checks: [],
    ...overrides,
  };
}

/** HTML にある data-action の値 */
function actionsIn(html: string): string[] {
  return [...html.matchAll(/data-action="([^"]+)"/g)].map((m) => m[1]);
}

suite('renderDetailHtml', () => {
  test('CSP で nonce の付いたスクリプトだけを許す', () => {
    const html = renderDetailHtml(t, detail(), NONE, context);
    assert.match(html, /http-equiv="Content-Security-Policy"/);
    assert.match(html, /default-src 'none'/);
    assert.match(html, /script-src 'nonce-abc123'/);
    assert.match(html, /<script nonce="abc123">/);
  });

  test('タイトルなど GitHub の HTML 以外の文字列はエスケープし、本文の HTML はそのまま入れる', () => {
    const html = renderDetailHtml(
      t,
      detail({ title: '<img src=x onerror=alert(1)>', labels: ['"><b>'] }),
      NONE,
      context
    );
    assert.ok(!html.includes('<img src=x'));
    assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
    assert.ok(!html.includes('"><b>'));
    assert.ok(html.includes('<p>Body <strong>here</strong></p>'));
  });

  test('操作をすべてオフにすると、入力欄と GitHub を変える操作を出さない', () => {
    const html = renderDetailHtml(t, detail(), NONE, context);
    assert.ok(!html.includes('<textarea'));
    assert.deepStrictEqual(actionsIn(html), [
      'refresh',
      'openInBrowser',
      'copyUrl',
      'checkout',
      'askAi',
    ]);
  });

  test('すべてオンにすると、ほかの人の開いた PR にはコメント、レビュー、マージ、閉じるを出す', () => {
    const html = renderDetailHtml(t, detail(), ALL, context);
    assert.ok(html.includes('<textarea'));
    for (const action of ['comment', 'approve', 'requestChanges', 'merge', 'close']) {
      assert.ok(actionsIn(html).includes(action), action);
    }
    assert.ok(!actionsIn(html).includes('reopen'));
  });

  test('自分の PR はレビューできない', () => {
    const actions = actionsIn(renderDetailHtml(t, detail({ viewerDidAuthor: true }), ALL, context));
    assert.ok(!actions.includes('approve'));
    assert.ok(!actions.includes('requestChanges'));
    assert.ok(actions.includes('comment'));
  });

  test('ドラフトの PR はマージを出さない', () => {
    const actions = actionsIn(renderDetailHtml(t, detail({ isDraft: true }), ALL, context));
    assert.ok(!actions.includes('merge'));
  });

  test('閉じた PR は開き直すだけを出し、マージ済みの PR は状態を変える操作を出さない', () => {
    const closed = actionsIn(renderDetailHtml(t, detail({ state: 'CLOSED' }), ALL, context));
    assert.ok(closed.includes('reopen'));
    for (const action of ['close', 'merge', 'approve', 'checkout']) {
      assert.ok(!closed.includes(action), action);
    }
    const merged = actionsIn(renderDetailHtml(t, detail({ state: 'MERGED' }), ALL, context));
    for (const action of ['close', 'reopen', 'merge', 'approve']) {
      assert.ok(!merged.includes(action), action);
    }
  });

  test('Issue にはレビュー、マージ、チェックアウトを出さない', () => {
    const actions = actionsIn(
      renderDetailHtml(
        t,
        detail({ kind: 'issue', url: 'https://github.com/acme/web/issues/5' }),
        ALL,
        context
      )
    );
    for (const action of ['approve', 'requestChanges', 'merge', 'checkout']) {
      assert.ok(!actions.includes(action), action);
    }
    assert.ok(actions.includes('comment'));
    assert.ok(actions.includes('close'));
  });

  test('CI、未解決のレビューコメント、レビュー、コメントを出す', () => {
    const html = renderDetailHtml(
      t,
      detail({
        checks: [{ name: 'unit-test', state: 'failure', url: 'https://ci/1' }],
        unresolvedThreads: [
          {
            path: 'src/a.ts',
            line: 10,
            isOutdated: false,
            comments: [
              { author: 'carol', createdAt: '2026-12-02T00:00:00Z', bodyHtml: '<p>Here</p>' },
            ],
          },
        ],
        reviews: [
          {
            author: 'dave',
            state: 'CHANGES_REQUESTED',
            createdAt: '2026-12-02T00:00:00Z',
            bodyHtml: '<p>Fix</p>',
          },
        ],
        comments: [{ author: 'erin', createdAt: '2026-12-02T00:00:00Z', bodyHtml: '<p>Hi</p>' }],
      }),
      NONE,
      context
    );
    for (const text of [
      'unit-test',
      'https://ci/1',
      'src/a.ts:10',
      '<p>Here</p>',
      'dave',
      '<p>Fix</p>',
      'erin',
      '<p>Hi</p>',
    ]) {
      assert.ok(html.includes(text), text);
    }
  });
});

suite('renderMessageHtml', () => {
  test('メッセージをエスケープして出す', () => {
    const html = renderMessageHtml('Error', '<b>boom</b>', context);
    assert.ok(html.includes('&lt;b&gt;boom&lt;/b&gt;'));
    assert.match(html, /default-src 'none'/);
  });
});
