import * as assert from 'assert';
import { buildItemContextRequest, parseItemContext } from '../../github/itemContext';

suite('buildItemContextRequest', () => {
  test('URL は変数で渡し、問い合わせに埋め込まない', () => {
    const request = buildItemContextRequest('https://github.com/acme/web/pull/12');
    assert.deepStrictEqual(request.variables, { url: 'https://github.com/acme/web/pull/12' });
    assert.ok(request.query.includes('resource(url: $url)'));
    assert.ok(!request.query.includes('acme'));
  });
});

suite('parseItemContext', () => {
  test('Issue の本文とラベルを読む', () => {
    const body = JSON.stringify({
      data: {
        resource: {
          __typename: 'Issue',
          body: 'Steps to reproduce',
          labels: { nodes: [{ name: 'bug' }] },
        },
      },
    });
    assert.deepStrictEqual(parseItemContext(body), {
      body: 'Steps to reproduce',
      labels: ['bug'],
      unresolvedComments: [],
      reviews: [],
      failedChecks: [],
    });
  });

  test('PR の未解決のレビューコメント、レビューの本文、失敗した CI を読む', () => {
    const body = JSON.stringify({
      data: {
        resource: {
          __typename: 'PullRequest',
          body: 'Adds search',
          headRefName: 'feat/search',
          baseRefName: 'main',
          labels: { nodes: [] },
          reviewThreads: {
            nodes: [
              {
                isResolved: false,
                isOutdated: false,
                path: 'src/a.ts',
                line: 10,
                comments: { nodes: [{ author: { login: 'bob' }, body: 'Handle null' }] },
              },
              {
                isResolved: true,
                isOutdated: false,
                path: 'src/b.ts',
                line: 1,
                comments: { nodes: [{ author: { login: 'bob' }, body: 'Done already' }] },
              },
              {
                isResolved: false,
                isOutdated: true,
                path: 'src/c.ts',
                line: null,
                comments: { nodes: [{ author: null, body: 'Old' }] },
              },
            ],
          },
          reviews: {
            nodes: [
              { author: { login: 'bob' }, state: 'CHANGES_REQUESTED', body: 'Needs tests' },
              { author: { login: 'carol' }, state: 'COMMENTED', body: '' },
            ],
          },
          commits: {
            nodes: [
              {
                commit: {
                  statusCheckRollup: {
                    contexts: {
                      nodes: [
                        { __typename: 'CheckRun', name: 'unit', conclusion: 'FAILURE' },
                        { __typename: 'CheckRun', name: 'lint', conclusion: 'SUCCESS' },
                        { __typename: 'CheckRun', name: 'e2e', conclusion: 'TIMED_OUT' },
                        { __typename: 'StatusContext', context: 'ci/legacy', state: 'ERROR' },
                      ],
                    },
                  },
                },
              },
            ],
          },
        },
      },
    });
    assert.deepStrictEqual(parseItemContext(body), {
      body: 'Adds search',
      labels: [],
      headRefName: 'feat/search',
      baseRefName: 'main',
      unresolvedComments: [
        { author: 'bob', path: 'src/a.ts', line: 10, body: 'Handle null' },
        { author: undefined, path: 'src/c.ts', line: undefined, body: 'Old' },
      ],
      reviews: [{ author: 'bob', state: 'CHANGES_REQUESTED', body: 'Needs tests' }],
      failedChecks: ['unit', 'e2e', 'ci/legacy'],
    });
  });

  test('見つからない時（resource が null）は例外にする', () => {
    assert.throws(() => parseItemContext(JSON.stringify({ data: { resource: null } })));
  });
});
