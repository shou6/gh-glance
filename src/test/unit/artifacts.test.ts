import * as assert from 'assert';
import { parseArtifacts } from '../../github/artifacts';
import { CommandRunner, GhClient } from '../../github/ghClient';

const MARKDOWN = {
  id: 100,
  number: 1,
  name: 'Copilot Code Review',
  type: 'generic',
  body: '## Results\n\nAll tests passed.',
  creator: { id: 1, login: 'Copilot' },
  updated_by_actor: { id: 2, login: 'bob' },
  commit_oid: null,
  created_at: '2026-12-20T00:00:00Z',
  updated_at: '2026-12-21T00:00:00Z',
};
const HTML = {
  ...MARKDOWN,
  id: 101,
  number: 2,
  name: 'report',
  type: 'embedded_html',
  body: '<!doctype html><h1>Report</h1>',
  updated_by_actor: null,
  updated_at: null,
};

type Result = { stdout: string; stderr: string; code: number };

/** 引数と標準入力を覚え、応答を関数で決める */
function runner(respond: (args: string[]) => Partial<Result>) {
  const calls: { args: string[]; input?: string }[] = [];
  const run: CommandRunner = async (_file, args, input) => {
    calls.push({ args, input });
    return { stdout: '', stderr: '', code: 0, ...respond(args) };
  };
  return { run, calls };
}

suite('parseArtifacts', () => {
  test('一覧の応答を読み、作成者と更新日時が無い時は作成時のものを使う', () => {
    assert.deepStrictEqual(parseArtifacts(JSON.stringify([MARKDOWN, HTML])), [
      {
        number: 1,
        name: 'Copilot Code Review',
        kind: 'markdown',
        author: 'bob',
        updatedAt: '2026-12-21T00:00:00Z',
        source: '## Results\n\nAll tests passed.',
      },
      {
        number: 2,
        name: 'report',
        kind: 'html',
        author: 'Copilot',
        updatedAt: '2026-12-20T00:00:00Z',
        source: '<!doctype html><h1>Report</h1>',
      },
    ]);
  });

  test('一覧でない応答は例外にする', () => {
    assert.throws(() => parseArtifacts('{"message":"x"}'));
  });
});

suite('GhClient.fetchArtifacts', () => {
  test('最新のコミットの一覧を取り、Markdown だけを GitHub で HTML にする', async () => {
    const { run, calls } = runner((args) =>
      args.includes('markdown')
        ? { stdout: '<h2>Results</h2>' }
        : { stdout: JSON.stringify([MARKDOWN, HTML]) }
    );
    const artifacts = await new GhClient(run).fetchArtifacts('ghe.example.com', 'acme/web', 12);
    assert.strictEqual(artifacts?.length, 2);
    assert.strictEqual(artifacts[0].bodyHtml, '<h2>Results</h2>');
    assert.strictEqual(artifacts[1].bodyHtml, undefined);
    assert.strictEqual(calls.length, 2);
    // commit_oid を付けないと、最新のコミットのものが返る
    assert.deepStrictEqual(calls[0].args, [
      'api',
      '--hostname',
      'ghe.example.com',
      'repos/acme/web/pulls/12/artifacts?per_page=100',
    ]);
    // 本文は長いことがあるので、引数でなく標準入力で渡す
    assert.deepStrictEqual(calls[1].args, [
      'api',
      '--hostname',
      'ghe.example.com',
      'markdown',
      '--input',
      '-',
    ]);
    assert.deepStrictEqual(JSON.parse(calls[1].input ?? ''), {
      text: MARKDOWN.body,
      mode: 'gfm',
      context: 'acme/web',
    });
  });

  test('Artifact に対応していないサーバー（404）では undefined を返す', async () => {
    const { run } = runner(() => ({ code: 1, stderr: 'gh: Not Found (HTTP 404)' }));
    assert.strictEqual(await new GhClient(run).fetchArtifacts('h', 'acme/web', 12), undefined);
  });

  test('ほかの失敗はエラーにする', async () => {
    const { run } = runner(() => ({ code: 1, stderr: 'gh: down (HTTP 503)' }));
    await assert.rejects(new GhClient(run).fetchArtifacts('h', 'acme/web', 12), /503/);
  });

  test('Markdown を HTML にできなくても、一覧は返す', async () => {
    const { run } = runner((args) =>
      args.includes('markdown')
        ? { code: 1, stderr: 'HTTP 500' }
        : { stdout: JSON.stringify([MARKDOWN]) }
    );
    const artifacts = await new GhClient(run).fetchArtifacts('h', 'acme/web', 12);
    assert.strictEqual(artifacts?.[0].source, MARKDOWN.body);
    assert.strictEqual(artifacts[0].bodyHtml, undefined);
  });
});
