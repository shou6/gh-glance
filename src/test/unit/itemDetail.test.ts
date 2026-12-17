import * as assert from 'assert';
import {
  buildItemDetailRequest,
  buildRepoOptionsRequest,
  parseItemDetail,
  parseRepoOptions,
} from '../../github/itemDetail';

function response(resource: unknown): string {
  return JSON.stringify({ data: { resource } });
}

const issueNode = {
  __typename: 'Issue',
  number: 5,
  title: 'Crash on start',
  url: 'https://github.com/acme/web/issues/5',
  state: 'OPEN',
  author: { login: 'bob' },
  createdAt: '2026-12-01T00:00:00Z',
  bodyHTML: '<p>Steps</p>',
  viewerDidAuthor: true,
  repository: { nameWithOwner: 'acme/web' },
  labels: { nodes: [{ name: 'bug' }] },
  assignees: { nodes: [{ login: 'alice' }, { login: 'bob' }] },
  comments: {
    nodes: [
      {
        author: { login: 'alice' },
        createdAt: '2026-12-02T00:00:00Z',
        bodyHTML: '<p>Same here</p>',
      },
    ],
  },
};

suite('buildItemDetailRequest', () => {
  test('URL は変数で渡し、問い合わせに埋め込まない', () => {
    const request = buildItemDetailRequest('https://github.com/acme/web/pull/12');
    assert.deepStrictEqual(request.variables, { url: 'https://github.com/acme/web/pull/12' });
    assert.ok(request.query.includes('resource(url: $url)'));
    assert.ok(!request.query.includes('acme'));
  });

  test('本文は GitHub が整えた HTML で取る', () => {
    assert.match(buildItemDetailRequest('https://github.com/acme/web/issues/5').query, /bodyHTML/);
  });
});

suite('parseItemDetail', () => {
  test('Issue の本文、ラベル、コメントを読む', () => {
    assert.deepStrictEqual(parseItemDetail(response(issueNode)), {
      kind: 'issue',
      number: 5,
      title: 'Crash on start',
      url: 'https://github.com/acme/web/issues/5',
      repository: 'acme/web',
      state: 'OPEN',
      author: 'bob',
      createdAt: '2026-12-01T00:00:00Z',
      bodyHtml: '<p>Steps</p>',
      labels: ['bug'],
      assignees: ['alice', 'bob'],
      reviewRequests: [],
      viewerDidAuthor: true,
      isDraft: false,
      comments: [
        { author: 'alice', createdAt: '2026-12-02T00:00:00Z', bodyHtml: '<p>Same here</p>' },
      ],
      reviews: [],
      unresolvedThreads: [],
      resolvedThreads: [],
      checks: [],
    });
  });

  test('PR のブランチ、レビュー、未解決のスレッド、CI を読む', () => {
    const detail = parseItemDetail(
      response({
        ...issueNode,
        __typename: 'PullRequest',
        number: 12,
        url: 'https://github.com/acme/web/pull/12',
        state: 'MERGED',
        viewerDidAuthor: false,
        isDraft: true,
        headRefName: 'feature',
        baseRefName: 'main',
        reviewDecision: 'CHANGES_REQUESTED',
        mergeable: 'CONFLICTING',
        reviewRequests: {
          nodes: [
            { requestedReviewer: { __typename: 'User', login: 'erin' } },
            { requestedReviewer: { __typename: 'Team', combinedSlug: 'acme/core' } },
            { requestedReviewer: null },
          ],
        },
        reviews: {
          nodes: [
            {
              author: { login: 'carol' },
              state: 'CHANGES_REQUESTED',
              createdAt: '2026-12-03T00:00:00Z',
              bodyHTML: '<p>Fix it</p>',
            },
            { author: { login: 'dave' }, state: 'APPROVED', createdAt: '', bodyHTML: '' },
            {
              author: { login: 'erin' },
              state: 'COMMENTED',
              createdAt: '2026-12-04T00:00:00Z',
              bodyHTML: '',
              comments: {
                nodes: [{ path: 'src/c.ts', line: 3, originalLine: 2, bodyHTML: '<p>Nit</p>' }],
              },
            },
          ],
        },
        reviewThreads: {
          nodes: [
            {
              id: 'PRRT_1',
              isResolved: false,
              isOutdated: true,
              path: 'src/a.ts',
              line: 10,
              comments: {
                nodes: [{ author: { login: 'carol' }, createdAt: 'x', bodyHTML: '<p>Here</p>' }],
              },
            },
            {
              id: 'PRRT_2',
              isResolved: true,
              isOutdated: false,
              path: 'src/b.ts',
              line: 1,
              comments: { nodes: [] },
            },
          ],
        },
        commits: {
          nodes: [
            {
              commit: {
                statusCheckRollup: {
                  contexts: {
                    nodes: [
                      {
                        __typename: 'CheckRun',
                        name: 'build',
                        status: 'COMPLETED',
                        conclusion: 'SUCCESS',
                        detailsUrl: 'https://ci/build',
                      },
                      {
                        __typename: 'CheckRun',
                        name: 'test',
                        status: 'COMPLETED',
                        conclusion: 'TIMED_OUT',
                      },
                      {
                        __typename: 'CheckRun',
                        name: 'lint',
                        status: 'IN_PROGRESS',
                        conclusion: null,
                      },
                      {
                        __typename: 'CheckRun',
                        name: 'docs',
                        status: 'COMPLETED',
                        conclusion: 'SKIPPED',
                      },
                      {
                        __typename: 'StatusContext',
                        context: 'deploy',
                        state: 'ERROR',
                        targetUrl: 'https://ci/deploy',
                      },
                      { __typename: 'StatusContext', context: 'preview', state: 'PENDING' },
                    ],
                  },
                },
              },
            },
          ],
        },
      })
    );
    assert.strictEqual(detail.kind, 'pullRequest');
    assert.strictEqual(detail.state, 'MERGED');
    assert.strictEqual(detail.isDraft, true);
    assert.strictEqual(detail.headRefName, 'feature');
    assert.strictEqual(detail.baseRefName, 'main');
    assert.strictEqual(detail.reviewDecision, 'CHANGES_REQUESTED');
    assert.strictEqual(detail.mergeable, 'CONFLICTING');
    assert.deepStrictEqual(detail.reviews, [
      {
        author: 'carol',
        state: 'CHANGES_REQUESTED',
        createdAt: '2026-12-03T00:00:00Z',
        bodyHtml: '<p>Fix it</p>',
        comments: [],
      },
      {
        author: 'erin',
        state: 'COMMENTED',
        createdAt: '2026-12-04T00:00:00Z',
        bodyHtml: '',
        comments: [{ path: 'src/c.ts', line: 3, bodyHtml: '<p>Nit</p>' }],
      },
    ]);
    assert.deepStrictEqual(detail.reviewRequests, ['erin', 'acme/core']);
    assert.deepStrictEqual(detail.unresolvedThreads, [
      {
        id: 'PRRT_1',
        path: 'src/a.ts',
        line: 10,
        isOutdated: true,
        comments: [{ author: 'carol', createdAt: 'x', bodyHtml: '<p>Here</p>' }],
      },
    ]);
    assert.deepStrictEqual(detail.resolvedThreads, [
      { id: 'PRRT_2', path: 'src/b.ts', line: 1, isOutdated: false, comments: [] },
    ]);
    assert.deepStrictEqual(detail.checks, [
      { name: 'build', state: 'success', url: 'https://ci/build' },
      { name: 'test', state: 'failure', url: undefined },
      { name: 'lint', state: 'pending', url: undefined },
      { name: 'docs', state: 'neutral', url: undefined },
      { name: 'deploy', state: 'failure', url: 'https://ci/deploy' },
      { name: 'preview', state: 'pending', url: undefined },
    ]);
  });

  test('PR の ID と、行へのコメントの対象の差分（diffHunk）を読む', () => {
    const hunk = '@@ -1,2 +1,3 @@\n a\n+b';
    const detail = parseItemDetail(
      response({
        ...issueNode,
        __typename: 'PullRequest',
        id: 'PR_kw1',
        url: 'https://github.com/acme/web/pull/12',
        reviews: {
          nodes: [
            {
              author: { login: 'erin' },
              state: 'COMMENTED',
              createdAt: 'x',
              bodyHTML: '',
              comments: {
                nodes: [{ path: 'a.ts', line: 2, bodyHTML: '<p>Nit</p>', diffHunk: hunk }],
              },
            },
          ],
        },
        reviewThreads: {
          nodes: [
            {
              id: 'PRRT_1',
              isResolved: false,
              isOutdated: false,
              path: 'a.ts',
              line: 2,
              comments: {
                nodes: [
                  {
                    author: { login: 'carol' },
                    createdAt: 'x',
                    bodyHTML: '<p>1</p>',
                    diffHunk: hunk,
                  },
                  {
                    author: { login: 'dave' },
                    createdAt: 'y',
                    bodyHTML: '<p>2</p>',
                    diffHunk: hunk,
                  },
                ],
              },
            },
          ],
        },
      })
    );
    assert.strictEqual(detail.pullRequestId, 'PR_kw1');
    assert.strictEqual(detail.reviews[0].comments[0].diffHunk, hunk);
    assert.strictEqual(detail.unresolvedThreads[0].diffHunk, hunk);
    assert.strictEqual(parseItemDetail(response(issueNode)).pullRequestId, undefined);
  });

  test('PR の ID と diffHunk を問い合わせる', () => {
    const { query } = buildItemDetailRequest('https://github.com/acme/web/pull/12');
    assert.match(query, /\.\.\. on PullRequest \{\s+id /);
    assert.strictEqual(query.match(/diffHunk/g)?.length, 2);
  });

  test('見つからない時は例外にする', () => {
    assert.throws(() => parseItemDetail(response(null)));
  });
});

suite('buildRepoOptionsRequest', () => {
  test('リポジトリのラベルと、割り当てられる人を取る。名前は変数で渡す', () => {
    const request = buildRepoOptionsRequest('acme/web');
    assert.deepStrictEqual(request.variables, { owner: 'acme', name: 'web' });
    assert.match(request.query, /labels\(/);
    assert.match(request.query, /assignableUsers\(/);
    assert.ok(!request.query.includes('acme'));
  });
});

suite('parseRepoOptions', () => {
  test('ラベルの名前とユーザー名を読む', () => {
    const body = JSON.stringify({
      data: {
        repository: {
          labels: { nodes: [{ name: 'bug' }, { name: 'docs' }] },
          assignableUsers: { nodes: [{ login: 'alice' }, { login: 'bob' }] },
        },
      },
    });
    assert.deepStrictEqual(parseRepoOptions(body), {
      labels: ['bug', 'docs'],
      users: ['alice', 'bob'],
    });
  });
});
