import type { CategoryId, CategoryResult, WorkItem } from '../../github/model';

/** テスト用の PR。必要な所だけ上書きする */
export function pr(overrides: Partial<WorkItem> = {}): WorkItem {
  return {
    kind: 'pullRequest',
    number: 12,
    title: 'Add search',
    url: 'https://github.com/acme/web/pull/12',
    updatedAt: '2026-12-01T00:00:00Z',
    author: 'alice',
    repository: 'acme/web',
    labels: [],
    commentCount: 0,
    isDraft: false,
    ...overrides,
  };
}

/** テスト用の Issue */
export function issue(overrides: Partial<WorkItem> = {}): WorkItem {
  return {
    kind: 'issue',
    number: 5,
    title: 'Crash on start',
    url: 'https://github.com/acme/web/issues/5',
    updatedAt: '2026-12-01T00:00:00Z',
    author: 'bob',
    repository: 'acme/web',
    labels: [],
    commentCount: 0,
    isDraft: false,
    ...overrides,
  };
}

/** 8 つの一覧のうち、指定したものだけに項目を入れる */
export function categories(items: Partial<Record<CategoryId, WorkItem[]>>): CategoryResult[] {
  const ids: CategoryId[] = [
    'reviewRequests',
    'createdPullRequests',
    'assignedPullRequests',
    'reviewedPullRequests',
    'mentionedPullRequests',
    'createdIssues',
    'assignedIssues',
    'mentionedIssues',
  ];
  return ids.map((id) => ({ id, items: items[id] ?? [], totalCount: (items[id] ?? []).length }));
}
