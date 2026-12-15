import * as assert from 'assert';
import { CommandRunner, GhClient, GhError, classifyGhFailure } from '../../github/ghClient';

const emptyDashboard = JSON.stringify({
  data: Object.fromEntries([0, 1, 2, 3, 4].map((i) => ['c' + i, { issueCount: 0, nodes: [] }])),
});

/** 呼ばれた引数を覚え、決まった結果を返す */
function fakeRunner(result: {
  stdout?: string;
  stderr?: string;
  code?: number;
  error?: NodeJS.ErrnoException;
}) {
  const calls: { file: string; args: string[] }[] = [];
  const run: CommandRunner = async (file, args) => {
    calls.push({ file, args });
    if (result.error) {
      throw result.error;
    }
    return { stdout: result.stdout ?? '', stderr: result.stderr ?? '', code: result.code ?? 0 };
  };
  return { run, calls };
}

suite('GhClient.fetchDashboard', () => {
  test('gh api graphql をホスト名付きで呼び、検索語を文字列、件数を数値として渡す', async () => {
    const { run, calls } = fakeRunner({ stdout: emptyDashboard });
    const client = new GhClient(run);
    const { categories } = await client.fetchDashboard('ghe.example.com', {
      extraQualifiers: '',
      includeTeamReviewRequests: true,
      maxItems: 25,
    });
    assert.strictEqual(categories.length, 5);
    const { file, args } = calls[0];
    assert.strictEqual(file, 'gh');
    assert.deepStrictEqual(args.slice(0, 4), ['api', 'graphql', '--hostname', 'ghe.example.com']);
    assert.ok(args.includes('first=25'));
    assert.strictEqual(args[args.indexOf('first=25') - 1], '-F');
    const q0 = args.findIndex((a) => a.startsWith('q0='));
    assert.strictEqual(args[q0 - 1], '-f');
  });

  test('gh が見つからない時は notInstalled のエラーにする', async () => {
    const error: NodeJS.ErrnoException = Object.assign(new Error('spawn gh ENOENT'), {
      code: 'ENOENT',
    });
    const client = new GhClient(fakeRunner({ error }).run);
    await assert.rejects(
      client.fetchDashboard('github.com', {
        extraQualifiers: '',
        includeTeamReviewRequests: true,
        maxItems: 10,
      }),
      (err: unknown) => err instanceof GhError && err.reason === 'notInstalled'
    );
  });

  test('終了コードが 0 以外の時は、stderr の内容で理由を分ける', async () => {
    const client = new GhClient(
      fakeRunner({ code: 4, stderr: 'To get started with GitHub CLI, please run:  gh auth login' })
        .run
    );
    await assert.rejects(
      client.fetchDashboard('github.com', {
        extraQualifiers: '',
        includeTeamReviewRequests: true,
        maxItems: 10,
      }),
      (err: unknown) => err instanceof GhError && err.reason === 'notAuthenticated'
    );
  });

  test('gh が 0 以外で終わっても、応答にデータがあれば読めた分を使う', async () => {
    const stdout = JSON.stringify({
      data: { c0: { issueCount: 0, nodes: [] } },
      errors: [{ message: 'SSO' }],
    });
    const client = new GhClient(fakeRunner({ code: 1, stdout, stderr: 'gh: SSO' }).run);
    const { warnings } = await client.fetchDashboard('github.com', {
      extraQualifiers: '',
      includeTeamReviewRequests: true,
      maxItems: 10,
    });
    assert.deepStrictEqual(warnings, ['SSO']);
  });
});

suite('GhClient.search', () => {
  test('検索結果を 1 つの一覧として返す', async () => {
    const stdout = JSON.stringify({
      data: {
        c0: {
          issueCount: 1,
          nodes: [
            {
              __typename: 'Issue',
              number: 1,
              title: 'Login bug',
              url: 'https://github.com/acme/web/issues/1',
              updatedAt: '2026-12-01T00:00:00Z',
              author: { login: 'bob' },
              repository: { nameWithOwner: 'acme/web' },
              labels: { nodes: [] },
              comments: { totalCount: 0 },
            },
          ],
        },
      },
    });
    const client = new GhClient(fakeRunner({ stdout }).run);
    const result = await client.search('github.com', 'login', '', 20);
    assert.strictEqual(result.items[0].title, 'Login bug');
  });
});

suite('classifyGhFailure', () => {
  test('認証が無い、または切れている', () => {
    assert.strictEqual(
      classifyGhFailure('You are not logged into any GitHub hosts.'),
      'notAuthenticated'
    );
    assert.strictEqual(classifyGhFailure('HTTP 401: Bad credentials'), 'notAuthenticated');
  });

  test('API の利用上限', () => {
    assert.strictEqual(
      classifyGhFailure('GraphQL: API rate limit exceeded for user'),
      'rateLimited'
    );
  });

  test('それ以外', () => {
    assert.strictEqual(classifyGhFailure('could not resolve host'), 'other');
  });
});

suite('GhClient.fetchItemContext', () => {
  test('項目の URL を変数にして gh api graphql を呼び、本文を読む', async () => {
    const stdout = JSON.stringify({
      data: { resource: { __typename: 'Issue', body: 'Body', labels: { nodes: [] } } },
    });
    const { run, calls } = fakeRunner({ stdout });
    const context = await new GhClient(run).fetchItemContext(
      'github.com',
      'https://github.com/acme/web/issues/5'
    );
    assert.strictEqual(context.body, 'Body');
    const { args } = calls[0];
    assert.deepStrictEqual(args.slice(0, 4), ['api', 'graphql', '--hostname', 'github.com']);
    assert.strictEqual(args[args.indexOf('url=https://github.com/acme/web/issues/5') - 1], '-f');
  });
});
