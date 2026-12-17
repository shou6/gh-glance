import type { CategoryId, CategoryResult, CheckState, WorkItem } from '../github/model';

/** 前回の取得から変わったことのうち、知らせるもの */
export type ChangeEvent =
  | { type: 'reviewRequested'; item: WorkItem }
  | { type: 'assigned'; item: WorkItem }
  | { type: 'checksFailed'; item: WorkItem }
  | { type: 'approved'; item: WorkItem }
  | { type: 'changesRequested'; item: WorkItem }
  | { type: 'commented'; item: WorkItem }
  | { type: 'mentioned'; item: WorkItem };

function itemsOf(categories: CategoryResult[], id: CategoryId): WorkItem[] {
  return categories.find((c) => c.id === id)?.items ?? [];
}

function urls(categories: CategoryResult[], id: CategoryId): Set<string> {
  return new Set(itemsOf(categories, id).map((item) => item.url));
}

function isFailing(state: CheckState | undefined): boolean {
  return state === 'FAILURE' || state === 'ERROR';
}

/**
 * 前回と今回の一覧を比べて、知らせる変化を返す。
 * 初回の読み込み（前回が無い）は、すでにある項目をすべて新着と誤らないよう何も返さない
 */
export function diffDashboards(
  prev: CategoryResult[] | undefined,
  next: CategoryResult[]
): ChangeEvent[] {
  if (prev === undefined) {
    return [];
  }
  const events: ChangeEvent[] = [];

  const knownRequests = urls(prev, 'reviewRequests');
  for (const item of itemsOf(next, 'reviewRequests')) {
    if (!knownRequests.has(item.url)) {
      events.push({ type: 'reviewRequested', item });
    }
  }

  // 自分で作って自分にアサインしたものは、知らせるまでもない
  const createdByMe = new Set([
    ...urls(next, 'createdPullRequests'),
    ...urls(next, 'createdIssues'),
  ]);
  for (const id of ['assignedPullRequests', 'assignedIssues'] as const) {
    const known = urls(prev, id);
    for (const item of itemsOf(next, id)) {
      if (!known.has(item.url) && !createdByMe.has(item.url)) {
        events.push({ type: 'assigned', item });
      }
    }
  }

  // 自分の PR は、前回から状態が変わったものだけを知らせる。新しく作った PR は比べる相手が無い
  const before = new Map(itemsOf(prev, 'createdPullRequests').map((item) => [item.url, item]));
  for (const item of itemsOf(next, 'createdPullRequests')) {
    const old = before.get(item.url);
    if (!old) {
      continue;
    }
    if (isFailing(item.checkState) && !isFailing(old.checkState)) {
      events.push({ type: 'checksFailed', item });
    }
    if (item.reviewState !== old.reviewState) {
      if (item.reviewState === 'approved') {
        events.push({ type: 'approved', item });
      } else if (item.reviewState === 'changesRequested') {
        events.push({ type: 'changesRequested', item });
      } else if (item.reviewState === 'commented') {
        events.push({ type: 'commented', item });
      }
    }
  }

  // レビューした PR は、増えても減っても自分の対応は要らないので知らせない
  for (const id of ['mentionedPullRequests', 'mentionedIssues'] as const) {
    const known = urls(prev, id);
    for (const item of itemsOf(next, id)) {
      if (!known.has(item.url)) {
        events.push({ type: 'mentioned', item });
      }
    }
  }
  return events;
}
