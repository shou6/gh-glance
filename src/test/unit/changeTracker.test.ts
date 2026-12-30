import * as assert from 'assert';
import { ChangeTracker } from '../../notify/changeTracker';
import { categories, pr } from '../support/items';

const HOST = 'github.com';

suite('ChangeTracker', () => {
  test('最初の結果は比べる相手が無いので、変化にしない', () => {
    const tracker = new ChangeTracker();
    assert.deepStrictEqual(tracker.take(HOST).events, []);
    tracker.update(HOST, categories({ reviewRequests: [pr()] }), 100);
    assert.deepStrictEqual(tracker.take(HOST).events, []);
  });

  test('変化と、まだ起きていなかった日時を返す。2 度は返さない', () => {
    const tracker = new ChangeTracker();
    tracker.update(HOST, categories({}), 100);
    tracker.update(HOST, categories({ reviewRequests: [pr()] }), 200);
    const { events, since } = tracker.take(HOST);
    assert.deepStrictEqual(
      events.map((e) => e.type),
      ['reviewRequested']
    );
    assert.strictEqual(since, 100);
    assert.deepStrictEqual(tracker.take(HOST), { events: [], since: 200 });
  });

  test('取り出さない間の変化は、次に取り出した時にまとめて返す。元に戻った変化は返さない', () => {
    const tracker = new ChangeTracker();
    const own = (checkState: 'SUCCESS' | 'FAILURE') =>
      pr({ url: 'own', reviewState: 'waiting', checkState });
    tracker.update(HOST, categories({ createdPullRequests: [own('SUCCESS')] }), 100);
    tracker.update(HOST, categories({ createdPullRequests: [own('FAILURE')] }), 200);
    tracker.update(
      HOST,
      categories({ createdPullRequests: [own('SUCCESS')], reviewRequests: [pr()] }),
      300
    );
    const { events, since } = tracker.take(HOST);
    assert.deepStrictEqual(
      events.map((e) => e.type),
      ['reviewRequested']
    );
    assert.strictEqual(since, 100);
  });

  test('ホストごとに分けて覚え、消した後は最初からやり直す', () => {
    const tracker = new ChangeTracker();
    tracker.update('a', categories({}), 100);
    tracker.update('b', categories({}), 100);
    assert.deepStrictEqual(tracker.hosts, ['a', 'b']);
    tracker.delete('a');
    tracker.update('a', categories({ reviewRequests: [pr()] }), 200);
    tracker.update('b', categories({ reviewRequests: [pr()] }), 200);
    assert.strictEqual(tracker.take('a').events.length, 0);
    assert.strictEqual(tracker.take('b').events.length, 1);
    tracker.clear();
    assert.deepStrictEqual(tracker.hosts, []);
  });
});
