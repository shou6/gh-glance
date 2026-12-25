import * as assert from 'assert';
import type { ItemDetail } from '../../github/itemDetail';
import { parseUnifiedDiff } from '../../github/prDiff';
import { PanelActions, renderDetailHtml, renderMessageHtml } from '../../view/detailHtml';

function t(message: string, ...args: (string | number)[]): string {
  return message.replace(/\{(\d+)\}/g, (_, index: string) => String(args[Number(index)] ?? ''));
}

const context = {
  nonce: 'abc123',
  cspSource: 'vscode-resource:',
  now: new Date('2026-12-15T12:00:00Z'),
};
const NONE: PanelActions = {
  comment: false,
  review: false,
  merge: false,
  closeReopen: false,
  labels: false,
  reviewers: false,
  assignees: false,
  titleAndDraft: false,
  reviewThreads: false,
};
const ALL: PanelActions = {
  comment: true,
  review: true,
  merge: true,
  closeReopen: true,
  labels: true,
  reviewers: true,
  assignees: true,
  titleAndDraft: true,
  reviewThreads: true,
};

const THREAD = {
  id: 'PRRT_1',
  path: 'src/a.ts',
  line: 10,
  isOutdated: false,
  comments: [{ author: 'carol', createdAt: '2026-12-02T00:00:00Z', bodyHtml: '<p>Here</p>' }],
};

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
    assignees: [],
    reviewRequests: [],
    viewerDidAuthor: false,
    isDraft: false,
    comments: [],
    reviews: [],
    unresolvedThreads: [],
    resolvedThreads: [],
    checks: [],
    ...overrides,
  };
}

/** HTML にある data-action の値 */
function actionsIn(html: string): string[] {
  return [...html.matchAll(/data-action="([^"]+)"/g)].map((m) => m[1]);
}

suite('renderDetailHtml', () => {
  test('左右に並ぶ幅の時だけ、右の列をスクロールしても見える位置に固定し、長い時は列の中でスクロールする', () => {
    const html = renderDetailHtml(t, detail(), NONE, context);
    assert.match(html, /\.layout \{[^}]*container-type: inline-size/);
    const media = /@container \(min-width: (\d+)px\) \{((?:[^{}]*\{[^}]*\})+)\s*\}/.exec(html);
    assert.ok(media, 'the rail rule is inside a min-width container query');
    // 本文の最小幅 480px、右の列 260px、間 32px で横に並ぶ（余白を除いた並びの幅で判定する）
    assert.strictEqual(Number(media[1]), 480 + 260 + 32);
    assert.match(media[2], /\.rail \{[^}]*position: sticky/);
    assert.match(media[2], /overflow-y: auto/);
    assert.match(media[0], /\.rail > \* \{ flex-shrink: 0; \}/);
    assert.match(media[2], /max-height: calc\(100vh/);
    assert.doesNotMatch(html.replace(media[0], ''), /position: sticky/);
  });

  test('本文の Markdown の表に罫線を付け、差分の表には付けない', () => {
    // GitHub は Markdown の表に role="table" を付けて返す
    const html = renderDetailHtml(t, detail(), NONE, context);
    assert.match(html, /\ntable\[role="table"\] \{[^}]*border-collapse: collapse/);
    const cells = /\ntable\[role="table"\] th, table\[role="table"\] td \{([^}]*)\}/.exec(html);
    assert.ok(cells, 'the cells of Markdown tables have a rule');
    assert.match(cells[1], /border: 1px solid var\(--vscode-/);
    assert.match(cells[1], /padding: /);
    assert.doesNotMatch(html, /\n(table|th|td)[ ,][^\n]*border: 1px/);
  });

  test('Markdown の表は語の途中で折り返さず、収まらない時は表だけを横にスクロールする', () => {
    const html = renderDetailHtml(t, detail(), NONE, context);
    assert.match(html, /table\[role="table"\] td \{[^}]*overflow-wrap: break-word/);
    // GitHub が表を囲む要素の名前（綴りは GitHub の応答のまま）
    assert.match(html, /\nmarkdown-accessiblity-table \{[^}]*overflow-x: auto/);
  });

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
            id: 'PRRT_1',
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
            comments: [],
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

suite('renderDetailHtml の編集とスレッド', () => {
  test('すべてオンにすると、ほかの人の開いた PR に編集、スレッドへの返信と解決、レビューのコメントを出す', () => {
    const html = renderDetailHtml(t, detail({ unresolvedThreads: [THREAD] }), ALL, context);
    const actions = actionsIn(html);
    for (const action of [
      'editLabels',
      'editAssignees',
      'editReviewers',
      'editTitle',
      'convertToDraft',
      'replyThread',
      'resolveThread',
      'reviewComment',
    ]) {
      assert.ok(actions.includes(action), action);
    }
    assert.ok(!actions.includes('markReady'));
    assert.match(html, /data-thread="PRRT_1"/);
  });

  test('操作をすべてオフにすると、編集とスレッドの操作を出さない', () => {
    const actions = actionsIn(
      renderDetailHtml(t, detail({ unresolvedThreads: [THREAD] }), NONE, context)
    );
    for (const action of [
      'editLabels',
      'editTitle',
      'replyThread',
      'resolveThread',
      'reviewComment',
    ]) {
      assert.ok(!actions.includes(action), action);
    }
  });

  test('ドラフトの PR はレビュー可能にするボタンを出す', () => {
    const actions = actionsIn(renderDetailHtml(t, detail({ isDraft: true }), ALL, context));
    assert.ok(actions.includes('markReady'));
    assert.ok(!actions.includes('convertToDraft'));
  });

  test('自分の PR でもレビューとしてのコメントは出す', () => {
    const actions = actionsIn(renderDetailHtml(t, detail({ viewerDidAuthor: true }), ALL, context));
    assert.ok(actions.includes('reviewComment'));
    assert.ok(!actions.includes('approve'));
  });

  test('Issue はレビュアーとドラフトを出さない', () => {
    const actions = actionsIn(
      renderDetailHtml(
        t,
        detail({ kind: 'issue', url: 'https://github.com/acme/web/issues/5' }),
        ALL,
        context
      )
    );
    for (const action of ['editLabels', 'editAssignees', 'editTitle']) {
      assert.ok(actions.includes(action), action);
    }
    for (const action of ['editReviewers', 'markReady', 'convertToDraft', 'reviewComment']) {
      assert.ok(!actions.includes(action), action);
    }
  });

  test('担当者とレビュー依頼中の人を出す', () => {
    const html = renderDetailHtml(
      t,
      detail({ assignees: ['alice'], reviewRequests: ['erin', 'acme/core'] }),
      NONE,
      context
    );
    for (const name of ['alice', 'erin', 'acme/core']) {
      assert.ok(html.includes(name), name);
    }
  });
});

suite('renderDetailHtml のレビューとスレッドの表示', () => {
  test('レビューの行へのコメントを、ファイルと行と一緒にやり取りに出す', () => {
    const html = renderDetailHtml(
      t,
      detail({
        reviews: [
          {
            author: 'erin',
            state: 'COMMENTED',
            createdAt: '2026-12-02T00:00:00Z',
            bodyHtml: '',
            comments: [{ path: 'src/c.ts', line: 3, bodyHtml: '<p>Nit</p>' }],
          },
        ],
      }),
      NONE,
      context
    );
    assert.ok(html.includes('src/c.ts:3'));
    assert.ok(html.includes('<p>Nit</p>'));
  });

  test('解決済みのスレッドは、折りたたんで出す', () => {
    const html = renderDetailHtml(
      t,
      detail({ resolvedThreads: [{ ...THREAD, id: 'PRRT_9', path: 'src/z.ts' }] }),
      ALL,
      context
    );
    assert.match(html, /<details[^>]*>[\s\S]*src\/z\.ts:10[\s\S]*<\/details>/);
    assert.ok(!html.includes('data-thread="PRRT_9"'));
  });

  test('タイトルの編集はアイコンだけのボタンにし、名前は aria-label で付ける', () => {
    const html = renderDetailHtml(t, detail(), ALL, context);
    const match = /<button data-action="editTitle"([^>]*)>([\s\S]*?)<\/button>/.exec(html);
    assert.ok(match);
    assert.match(match[1], /aria-label="Edit Title"/);
    assert.ok(!match[2].includes('Edit Title'));
  });
});

suite('renderMessageHtml', () => {
  test('メッセージをエスケープして出す', () => {
    const html = renderMessageHtml('Error', '<b>boom</b>', context);
    assert.ok(html.includes('&lt;b&gt;boom&lt;/b&gt;'));
    assert.match(html, /default-src 'none'/);
  });
});

const DIFF = parseUnifiedDiff(
  [
    'diff --git a/src/todo.js b/src/todo.js',
    '--- a/src/todo.js',
    '+++ b/src/todo.js',
    '@@ -10,3 +10,3 @@',
    ' const a = 1;',
    '-return <b>title</b>;',
    '+return title.trim();',
    ' }',
    'diff --git a/logo.png b/logo.png',
    'Binary files a/logo.png and b/logo.png differ',
  ].join('\n')
);
const PENDING = {
  id: 7,
  path: 'src/todo.js',
  side: 'RIGHT' as const,
  line: 11,
  body: '<i>why</i>?',
};

suite('renderDetailHtml の変更されたファイル', () => {
  test('PR は「やり取り」と「変更されたファイル」のタブを出し、Issue は出さない', () => {
    const html = renderDetailHtml(t, detail(), NONE, context, { files: DIFF, pending: [] });
    assert.match(html, /data-tab="conversation"/);
    assert.match(
      html,
      /data-tab="files"[^>]*>[^<]*Files Changed[^<]*<span class="count">2<\/span>/
    );
    const issueHtml = renderDetailHtml(
      t,
      detail({ kind: 'issue', url: 'https://github.com/acme/web/issues/5' }),
      NONE,
      context
    );
    assert.ok(!issueHtml.includes('data-tab='));
  });

  test('差分をファイルごとに、行番号と追加・削除の色付きで出し、本文はエスケープする', () => {
    const html = renderDetailHtml(t, detail(), NONE, context, { files: DIFF, pending: [] });
    assert.ok(html.includes('src/todo.js'));
    assert.match(
      html,
      /<tr class="line del">[\s\S]*?>11<[\s\S]*?return &lt;b&gt;title&lt;\/b&gt;;/
    );
    assert.match(html, /<tr class="line add">[\s\S]*?>11<[\s\S]*?return title\.trim\(\);/);
    assert.ok(!html.includes('<b>title</b>'));
    assert.ok(html.includes('Binary file not shown'));
  });

  test('レビューの設定がオンで開いた PR の時だけ、行にコメントのボタンを付ける', () => {
    const on = renderDetailHtml(t, detail(), ALL, context, { files: DIFF, pending: [] });
    assert.match(on, /class="add-comment" data-file="0" data-side="LEFT" data-line="11"/);
    assert.match(on, /class="add-comment" data-file="0" data-side="RIGHT" data-line="11"/);
    assert.match(on, /class="add-comment" data-file="0" data-side="RIGHT" data-line="10"/);
    const off = renderDetailHtml(t, detail(), NONE, context, { files: DIFF, pending: [] });
    assert.ok(!off.includes('class="add-comment"'));
    const merged = renderDetailHtml(t, detail({ state: 'MERGED' }), ALL, context, {
      files: DIFF,
      pending: [],
    });
    assert.ok(!merged.includes('class="add-comment"'));
  });

  test('保留中のコメントを対象の行の下に出し、消すボタンと件数、レビューを送る欄を付ける', () => {
    const html = renderDetailHtml(t, detail(), ALL, context, { files: DIFF, pending: [PENDING] });
    assert.match(
      html,
      /return title\.trim\(\);[\s\S]*?<tr class="pending-row">[\s\S]*?&lt;i&gt;why&lt;\/i&gt;\?[\s\S]*?data-action="removePending" data-pending="7"/
    );
    assert.ok(html.includes('1 pending comments'));
    assert.match(html, /<textarea id="review-body"/);
    for (const action of ['reviewComment', 'approve', 'requestChanges']) {
      assert.match(html, new RegExp('data-action="' + action + '" data-input="review-body"'));
    }
  });

  test('自分の PR は、レビューを送る欄にコメントだけを出す', () => {
    const html = renderDetailHtml(t, detail({ viewerDidAuthor: true }), ALL, context, {
      files: DIFF,
      pending: [PENDING],
    });
    assert.match(html, /data-action="reviewComment" data-input="review-body"/);
    assert.ok(!/data-action="approve" data-input/.test(html));
  });

  test('保留中のコメントがある時は、やり取りのレビューのボタンでも一緒に送ることを示す', () => {
    const html = renderDetailHtml(t, detail(), ALL, context, { files: DIFF, pending: [PENDING] });
    assert.ok(html.includes('1 pending comments will be sent with the review.'));
    const none = renderDetailHtml(t, detail(), ALL, context, { files: DIFF, pending: [] });
    assert.ok(!none.includes('will be sent with the review'));
  });

  test('差分を読み込み中、または読めなかった時はその旨を出す', () => {
    const loading = renderDetailHtml(t, detail(), ALL, context, { pending: [] });
    assert.ok(loading.includes('Loading changes...'));
    const failed = renderDetailHtml(t, detail(), ALL, context, {
      error: 'diff too large',
      pending: [],
    });
    assert.ok(failed.includes('Could not load the changes: diff too large'));
  });

  test('行へのコメントを書く入力欄はスクリプトで開き、addPending で送る', () => {
    const html = renderDetailHtml(t, detail(), ALL, context, { files: DIFF, pending: [] });
    assert.match(html, /addPending/);
    assert.match(html, /setState/);
  });
});

suite('renderDetailHtml の行へのコメントの差分', () => {
  const hunk = '@@ -1,6 +1,7 @@\n l1\n l2\n l3\n-old\n+new1\n+new2\n l4';

  test('スレッドに、対象の行までの差分を最後の 4 行だけ出す', () => {
    const html = renderDetailHtml(
      t,
      detail({ unresolvedThreads: [{ ...THREAD, diffHunk: hunk }] }),
      NONE,
      context
    );
    const block = /<table class="hunk">([\s\S]*?)<\/table>/.exec(html);
    assert.ok(block);
    assert.ok(!block[1].includes('l2'));
    assert.match(block[1], /<tr class="line del">[\s\S]*old/);
    assert.match(block[1], /<tr class="line add">[\s\S]*new2/);
    assert.match(block[1], /l4/);
    assert.ok(!block[1].includes('l3'));
  });

  test('レビューの行へのコメントにも差分を出す', () => {
    const html = renderDetailHtml(
      t,
      detail({
        reviews: [
          {
            author: 'erin',
            state: 'COMMENTED',
            createdAt: '2026-12-02T00:00:00Z',
            bodyHtml: '',
            comments: [{ path: 'src/c.ts', line: 3, bodyHtml: '<p>Nit</p>', diffHunk: hunk }],
          },
        ],
      }),
      NONE,
      context
    );
    assert.match(html, /<table class="hunk">[\s\S]*new2/);
  });
});

suite('renderDetailHtml の Artifact', () => {
  const base = { author: 'alice', updatedAt: '2026-12-15T10:00:00Z' };
  const markdown = {
    ...base,
    number: 1,
    name: 'Review <1>',
    kind: 'markdown' as const,
    source: '**ok**',
    bodyHtml: '<p><strong>ok</strong></p>',
  };
  const report = {
    ...base,
    number: 2,
    name: 'report',
    kind: 'html' as const,
    source: '<style>h1 { color: red }</style><h1 title="a">R&amp;D</h1><script>alert(1)</script>',
  };
  const render = (artifacts?: Parameters<typeof renderDetailHtml>[5]) =>
    renderDetailHtml(t, detail(), NONE, context, { pending: [] }, artifacts);

  test('件数付きのタブに、名前、作成者、GitHub へのリンクと Markdown の本文を出す', () => {
    const html = render({ items: [markdown] });
    assert.match(
      html,
      /data-tab="artifacts"[^>]*>[^<]*Artifacts[^<]*<span class="count">1<\/span>/
    );
    assert.ok(html.includes('data-panel="artifacts"'));
    assert.ok(html.includes('Review &lt;1&gt;'));
    assert.ok(html.includes('<p><strong>ok</strong></p>'));
    assert.ok(html.includes('href="https://github.com/acme/web/pull/12/artifacts/1"'));
  });

  test('HTML は、スクリプトも同一オリジンも許さない iframe に、エスケープして入れる', () => {
    const html = render({ items: [report] });
    const frame = /<iframe ([^>]*)><\/iframe>/.exec(html);
    assert.ok(frame);
    assert.match(frame[1], /sandbox=""/);
    assert.ok(frame[1].includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(frame[1].includes('title=&quot;a&quot;&gt;R&amp;amp;D'));
    assert.ok(!html.includes('<script>alert(1)'));
  });

  test('iframe は CSP を引き継ぐので、HTML の Artifact がある時だけインラインの style を許す', () => {
    assert.match(render({ items: [report] }), /style-src 'unsafe-inline'/);
    assert.match(render({ items: [markdown] }), /style-src 'nonce-abc123'/);
    assert.match(render({ items: [report] }), /script-src 'nonce-abc123'/);
  });

  test('HTML にできなかった Markdown は、エスケープした元の文を出す', () => {
    const html = render({ items: [{ ...markdown, source: '<b>x</b>', bodyHtml: undefined }] });
    assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;'));
  });

  test('無い時と読めなかった時は、その旨を出す', () => {
    assert.ok(render({ items: [] }).includes('No artifacts for the latest commit'));
    assert.ok(render({ error: '<x>' }).includes('Could not load the artifacts: &lt;x&gt;'));
  });

  test('対応していないサーバーと Issue では、タブを出さない', () => {
    assert.ok(!render(undefined).includes('data-tab="artifacts"'));
    const issue = renderDetailHtml(
      t,
      detail({ kind: 'issue' }),
      NONE,
      context,
      { pending: [] },
      { items: [markdown] }
    );
    assert.ok(!issue.includes('data-panel="artifacts"'));
  });
});
