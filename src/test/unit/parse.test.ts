import * as assert from 'assert';
import { parseSearchResults, parseDashboardResponse } from '../../github/parse';

function prNode(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    __typename: 'PullRequest',
    number: 12,
    title: 'Add search',
    url: 'https://github.com/acme/web/pull/12',
    updatedAt: '2026-12-01T00:00:00Z',
    author: { login: 'alice' },
    repository: { nameWithOwner: 'acme/web' },
    labels: { nodes: [{ name: 'feature' }] },
    comments: { totalCount: 3 },
    isDraft: false,
    reviewDecision: 'APPROVED',
    mergeable: 'MERGEABLE',
    commits: { nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }] },
    ...overrides,
  };
}

const issueNode = {
  __typename: 'Issue',
  number: 5,
  title: 'Crash on start',
  url: 'https://github.com/acme/web/issues/5',
  updatedAt: '2026-11-30T00:00:00Z',
  author: null,
  repository: { nameWithOwner: 'acme/web' },
  labels: { nodes: [] },
  comments: { totalCount: 0 },
};

suite('parseSearchResults', () => {
  test('PR のレビューの判定、CI の結果、競合の有無を読む', () => {
    const [item] = parseSearchResults({ issueCount: 1, nodes: [prNode()] }).items;
    assert.deepStrictEqual(item, {
      kind: 'pullRequest',
      number: 12,
      title: 'Add search',
      url: 'https://github.com/acme/web/pull/12',
      updatedAt: '2026-12-01T00:00:00Z',
      author: 'alice',
      repository: 'acme/web',
      labels: ['feature'],
      commentCount: 3,
      isDraft: false,
      reviewDecision: 'APPROVED',
      checkState: 'SUCCESS',
      mergeable: 'MERGEABLE',
    });
  });

  test('Issue は PR の項目を持たず、退会したユーザーの作者は空にする', () => {
    const [item] = parseSearchResults({ issueCount: 1, nodes: [issueNode] }).items;
    assert.strictEqual(item.kind, 'issue');
    assert.strictEqual(item.author, undefined);
    assert.strictEqual(item.reviewDecision, undefined);
    assert.strictEqual(item.checkState, undefined);
  });

  test('CI が無い PR や、レビューの判定が無い PR も読める', () => {
    const [item] = parseSearchResults({
      issueCount: 1,
      nodes: [
        prNode({
          reviewDecision: null,
          commits: { nodes: [{ commit: { statusCheckRollup: null } }] },
        }),
      ],
    }).items;
    assert.strictEqual(item.reviewDecision, undefined);
    assert.strictEqual(item.checkState, undefined);
  });

  test('権限が無いなどで null の要素は飛ばし、件数は総数を返す', () => {
    const result = parseSearchResults({ issueCount: 120, nodes: [null, issueNode] });
    assert.strictEqual(result.items.length, 1);
    assert.strictEqual(result.totalCount, 120);
  });
});

suite('parseDashboardResponse', () => {
  test('5 つの検索結果を、一覧の順に振り分ける', () => {
    const data = {
      data: {
        c0: { issueCount: 1, nodes: [prNode()] },
        c1: { issueCount: 0, nodes: [] },
        c2: { issueCount: 0, nodes: [] },
        c3: { issueCount: 1, nodes: [issueNode] },
        c4: { issueCount: 0, nodes: [] },
      },
    };
    const { categories, warnings } = parseDashboardResponse(JSON.stringify(data));
    assert.deepStrictEqual(warnings, []);
    assert.deepStrictEqual(
      categories.map((c) => [c.id, c.items.length]),
      [
        ['reviewRequests', 1],
        ['createdPullRequests', 0],
        ['assignedPullRequests', 0],
        ['createdIssues', 1],
        ['assignedIssues', 0],
      ]
    );
  });

  test('データが無い GraphQL のエラーは、メッセージをつないで例外にする', () => {
    const body = JSON.stringify({ errors: [{ message: 'A' }, { message: 'B' }] });
    assert.throws(() => parseDashboardResponse(body), /A; B/);
  });

  test('一部だけのエラー（SAML SSO の組織など）は、読めた分を返し、エラーを警告にする', () => {
    const body = JSON.stringify({
      data: { c0: { issueCount: 2, nodes: [prNode(), null] } },
      errors: [{ message: 'Resource protected by organization SAML enforcement.' }],
    });
    const { categories, warnings } = parseDashboardResponse(body);
    assert.strictEqual(categories[0].items.length, 1);
    assert.strictEqual(categories[1].items.length, 0);
    assert.deepStrictEqual(warnings, ['Resource protected by organization SAML enforcement.']);
  });

  test('JSON でない応答は例外にする', () => {
    assert.throws(() => parseDashboardResponse('<html>'), /JSON/);
  });
});
