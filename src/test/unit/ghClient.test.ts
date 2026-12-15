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

suite('GhClient.fetchItemDetail', () => {
  test('URL を変数で渡して詳細を取る', async () => {
    const stdout = JSON.stringify({
      data: {
        resource: {
          __typename: 'Issue',
          number: 5,
          title: 'Crash',
          url: 'https://github.com/acme/web/issues/5',
          state: 'OPEN',
          repository: { nameWithOwner: 'acme/web' },
        },
      },
    });
    const { run, calls } = fakeRunner({ stdout });
    const detail = await new GhClient(run).fetchItemDetail(
      'github.com',
      'https://github.com/acme/web/issues/5'
    );
    assert.strictEqual(detail.title, 'Crash');
    assert.ok(calls[0].args.includes('url=https://github.com/acme/web/issues/5'));
  });
});

suite('GhClient.runAction', () => {
  test('gh に引数をそのまま渡す', async () => {
    const { run, calls } = fakeRunner({});
    await new GhClient(run, 'C:/gh/gh.exe').runAction(['pr', 'merge', 'u', '--merge']);
    assert.deepStrictEqual(calls, [
      { file: 'C:/gh/gh.exe', args: ['pr', 'merge', 'u', '--merge'] },
    ]);
  });

  test('失敗した時は gh のエラー出力を GhError にする', async () => {
    const { run } = fakeRunner({ code: 1, stderr: 'Pull request is not mergeable' });
    await assert.rejects(
      new GhClient(run).runAction(['pr', 'merge', 'u', '--merge']),
      (err: unknown) => err instanceof GhError && /not mergeable/.test(err.message)
    );
  });

  test('gh が無い時は notInstalled にする', async () => {
    const error: NodeJS.ErrnoException = Object.assign(new Error('spawn gh ENOENT'), {
      code: 'ENOENT',
    });
    const { run } = fakeRunner({ error });
    await assert.rejects(
      new GhClient(run).runAction(['pr', 'close', 'u']),
      (err: unknown) => err instanceof GhError && err.reason === 'notInstalled'
    );
  });
});

suite('GhClient.fetchRepoOptions', () => {
  test('リポジトリのラベルと割り当てられる人を取る', async () => {
    const stdout = JSON.stringify({
      data: {
        repository: {
          labels: { nodes: [{ name: 'bug' }] },
          assignableUsers: { nodes: [{ login: 'alice' }] },
        },
      },
    });
    const { run, calls } = fakeRunner({ stdout });
    const options = await new GhClient(run).fetchRepoOptions('github.com', 'acme/web');
    assert.deepStrictEqual(options, { labels: ['bug'], users: ['alice'] });
    assert.ok(calls[0].args.includes('owner=acme'));
    assert.ok(calls[0].args.includes('name=web'));
  });
});

suite('GhClient.mutate', () => {
  test('GraphQL のエラーがあれば、データがあっても GhError にする', async () => {
    const stdout = JSON.stringify({
      data: { resolveReviewThread: null },
      errors: [{ message: 'Resource not accessible by integration' }],
    });
    const { run } = fakeRunner({ stdout, code: 1 });
    await assert.rejects(
      new GhClient(run).mutate('github.com', { query: 'mutation { x }', variables: {} }),
      (err: unknown) => err instanceof GhError && /not accessible/.test(err.message)
    );
  });

  test('エラーが無ければ成功にする', async () => {
    const { run, calls } = fakeRunner({ stdout: JSON.stringify({ data: { x: { id: '1' } } }) });
    await new GhClient(run).mutate('ghe.example.com', {
      query: 'mutation($id: ID!) { x }',
      variables: { id: 'T_1' },
    });
    assert.ok(calls[0].args.includes('ghe.example.com'));
    assert.ok(calls[0].args.includes('id=T_1'));
  });
});
