import * as assert from 'assert';
import {
  CATEGORIES,
  buildDashboardRequest,
  buildSearchRequest,
  searchString,
} from '../../github/queries';

suite('searchString', () => {
  test('アーカイブ済みを除き、更新が新しい順に並べる', () => {
    assert.strictEqual(
      searchString('is:pr is:open author:@me', ''),
      'is:pr is:open author:@me archived:false sort:updated-desc'
    );
  });

  test('追加の条件（org: など）を足す', () => {
    assert.strictEqual(
      searchString('is:issue is:open assignee:@me', '  org:acme  '),
      'is:issue is:open assignee:@me archived:false org:acme sort:updated-desc'
    );
  });
});

suite('CATEGORIES', () => {
  test('8 つの一覧を、レビュー依頼から順に持つ', () => {
    assert.deepStrictEqual(
      CATEGORIES.map((c) => c.id),
      [
        'reviewRequests',
        'createdPullRequests',
        'assignedPullRequests',
        'reviewedPullRequests',
        'mentionedPullRequests',
        'createdIssues',
        'assignedIssues',
        'mentionedIssues',
      ]
    );
  });
});

suite('buildDashboardRequest', () => {
  test('8 つの検索を 1 回の GraphQL にまとめ、検索語は変数で渡す', () => {
    const request = buildDashboardRequest({
      extraQualifiers: '',
      includeTeamReviewRequests: true,
      maxItems: 30,
    });
    for (let i = 0; i < 8; i++) {
      assert.match(request.query, new RegExp('c' + i + ': search\\(query: \\$q' + i));
    }
    assert.strictEqual(request.variables.first, 30);
    const suffix = ' archived:false sort:updated-desc';
    assert.deepStrictEqual(
      [0, 1, 2, 3, 4, 5, 6, 7].map((i) => request.variables['q' + i]),
      [
        'is:pr is:open review-requested:@me' + suffix,
        'is:pr is:open author:@me' + suffix,
        'is:pr is:open assignee:@me -author:@me' + suffix,
        'is:pr is:open reviewed-by:@me -author:@me -review-requested:@me' + suffix,
        'is:pr is:open mentions:@me -author:@me -assignee:@me -review-requested:@me' + suffix,
        'is:issue is:open author:@me' + suffix,
        'is:issue is:open assignee:@me -author:@me' + suffix,
        'is:issue is:open mentions:@me -author:@me -assignee:@me' + suffix,
      ]
    );
  });

  test('チームへのレビュー依頼を含めない時は、自分宛てだけを探す', () => {
    const request = buildDashboardRequest({
      extraQualifiers: '',
      includeTeamReviewRequests: false,
      maxItems: 30,
    });
    assert.match(String(request.variables.q0), /^is:pr is:open user-review-requested:@me /);
  });

  test('PR のレビューの判定と CI の結果を取る', () => {
    const { query } = buildDashboardRequest({
      extraQualifiers: '',
      includeTeamReviewRequests: true,
      maxItems: 30,
    });
    assert.match(query, /reviewDecision/);
    assert.match(query, /statusCheckRollup/);
  });

  test('PR のレビューの依頼先と、レビュアーごとの最新のレビューを取る', () => {
    const { query } = buildDashboardRequest({
      extraQualifiers: '',
      includeTeamReviewRequests: true,
      maxItems: 30,
    });
    assert.match(query, /reviewRequests\(first: 10\)/);
    assert.match(query, /requestedReviewer/);
    assert.match(query, /latestOpinionatedReviews\(first: 10\)/);
    assert.match(query, /latestReviews\(first: 10\)/);
  });
});

suite('buildSearchRequest', () => {
  test('条件の指定が無い時は、自分が関わるものに絞る', () => {
    const request = buildSearchRequest('login bug', '', 20);
    assert.strictEqual(
      request.variables.q0,
      'login bug involves:@me archived:false sort:updated-desc'
    );
    assert.strictEqual(request.variables.first, 20);
  });

  test('追加の条件がある時は、それで絞る', () => {
    const request = buildSearchRequest('login bug', 'org:acme', 20);
    assert.strictEqual(request.variables.q0, 'login bug archived:false org:acme sort:updated-desc');
  });

  test('入力に検索の条件（involves: など）が含まれていれば、自分の条件は足さない', () => {
    const request = buildSearchRequest('crash repo:acme/web', '', 20);
    assert.strictEqual(
      request.variables.q0,
      'crash repo:acme/web archived:false sort:updated-desc'
    );
  });
});
