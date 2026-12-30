import * as assert from 'assert';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { NotificationGate } from '../../notify/gate';

const DAY_MS = 24 * 60 * 60_000;

suite('NotificationGate', () => {
  let dir: string;
  let now: number;
  const open = (windowId: string, root = dir) => new NotificationGate(root, windowId, () => now);

  setup(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'gh-glance-gate-'));
    now = 1000;
  });

  teardown(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  test('最後に前面にあったウィンドウだけが知らせる。まだ分からない時はどのウィンドウも知らせる', async () => {
    const a = open('a');
    const b = open('b');
    assert.deepStrictEqual([await a.isLastFocused(), await b.isLastFocused()], [true, true]);
    await a.markFocused();
    assert.deepStrictEqual([await a.isLastFocused(), await b.isLastFocused()], [true, false]);
    await b.markFocused();
    assert.deepStrictEqual([await a.isLastFocused(), await b.isLastFocused()], [false, true]);
  });

  test('ほかのウィンドウが知らせた変化は、知らせない', async () => {
    assert.strictEqual(await open('a').claim('ci:1', 900), true);
    now = 1100;
    // b の前回の取得は、a が知らせるより前
    assert.strictEqual(await open('b').claim('ci:1', 950), false);
    assert.strictEqual(await open('b').claim('ci:2', 950), true);
  });

  test('知らせた後に元へ戻り、また起きた変化は知らせる', async () => {
    const a = open('a');
    assert.strictEqual(await a.claim('ci:1', 900), true);
    now = 2000;
    assert.strictEqual(await a.claim('ci:1', 1500), true);
    assert.strictEqual(await open('b').claim('ci:1', 1500), false);
  });

  test('同時に呼んでも、1 つのウィンドウでは 1 度だけ', async () => {
    const a = open('a');
    const results = await Promise.all([a.claim('ci:1', 900), a.claim('ci:1', 900)]);
    assert.deepStrictEqual(results.sort(), [false, true]);
  });

  test('複数のウィンドウが同時に呼んでも、知らせるのは 1 つだけ', async () => {
    const windows = ['a', 'b', 'c', 'd'].map((id) => open(id));
    for (const key of ['ci:1', 'ci:2', 'ci:3']) {
      const claims = await Promise.all(windows.map((w) => w.claim(key, 900)));
      assert.strictEqual(claims.filter(Boolean).length, 1);
      const once = await Promise.all(windows.map((w) => w.claimOnce(key)));
      assert.strictEqual(once.filter(Boolean).length, 1);
    }
    assert.deepStrictEqual(await fs.readdir(path.join(dir, 'locks')), []);
  });

  test('記録の途中で落ちたウィンドウのロックが残っていても、知らせる', async () => {
    const a = open('a');
    await a.claimOnce('notInstalled');
    const [name] = await fs.readdir(path.join(dir, 'once'));
    await a.release('notInstalled');
    const lock = path.join(dir, 'locks', name);
    await fs.writeFile(lock, '');
    const old = new Date(Date.now() - 60_000);
    await fs.utimes(lock, old, old);
    assert.strictEqual(await a.claimOnce('notInstalled'), true);
    assert.deepStrictEqual(await fs.readdir(path.join(dir, 'locks')), []);
  });

  test('ほかのウィンドウで解決した後にまた起きた時は、前に知らせたウィンドウでも知らせる', async () => {
    const a = open('a');
    assert.strictEqual(await a.claimOnce('notAuthenticated'), true);
    await open('b').release('notAuthenticated');
    assert.strictEqual(await a.claimOnce('notAuthenticated'), true);
  });

  test('claimOnce は、開き直しても、解決するまで 1 度だけ', async () => {
    assert.strictEqual(await open('a').claimOnce('notInstalled'), true);
    now += 365 * DAY_MS;
    const reopened = open('b');
    await reopened.cleanUp();
    assert.strictEqual(await reopened.claimOnce('notInstalled'), false);
    await reopened.release('notInstalled');
    assert.strictEqual(await open('c').claimOnce('notInstalled'), true);
  });

  test('古い記録だけを消す', async () => {
    await open('a').claim('old', 0);
    now += 40 * DAY_MS;
    await open('a').claim('new', 0);
    await open('b').cleanUp();
    assert.strictEqual((await fs.readdir(path.join(dir, 'shown'))).length, 1);
    assert.strictEqual(await open('b').claim('new', 0), false);
  });

  test('記録できない時も知らせ、同じウィンドウでは繰り返さない', async () => {
    const file = path.join(dir, 'file');
    await fs.writeFile(file, '');
    const a = open('a', file);
    await a.markFocused();
    await a.cleanUp();
    assert.strictEqual(await a.isLastFocused(), true);
    assert.strictEqual(await a.claimOnce('notInstalled'), true);
    assert.strictEqual(await a.claimOnce('notInstalled'), false);
    await a.release('notInstalled');
    assert.strictEqual(await a.claimOnce('notInstalled'), true);
  });
});
