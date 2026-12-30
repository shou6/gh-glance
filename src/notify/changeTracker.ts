import type { CategoryResult } from '../github/model';
import { ChangeEvent, diffDashboards } from './diff';

interface Snapshot {
  categories: CategoryResult[];
  /** 取得を始めた日時。これより後に起きたことは、categories に入っていないことがある */
  at: number;
}

/** まだ知らせていない変化 */
export interface UnseenChanges {
  events: ChangeEvent[];
  /** この日時の時点では、どの変化もまだ起きていなかった */
  since: number;
}

/**
 * 通知の比べる相手を、ホストごとに覚える。
 * 裏のウィンドウでは take を呼ばずに置いておき、前面に来た時にまとめて比べる。
 * 変化をためずに比べる相手を残すので、その間に元に戻った変化は知らせない
 */
export class ChangeTracker {
  /** 前回に知らせた時点の結果 */
  private readonly seen = new Map<string, Snapshot>();
  private readonly latest = new Map<string, Snapshot>();

  get hosts(): string[] {
    return [...this.latest.keys()];
  }

  /** 取得した結果を入れる。at は取得を始めた日時 */
  update(host: string, categories: CategoryResult[], at: number): void {
    const snapshot = { categories, at };
    this.latest.set(host, snapshot);
    if (!this.seen.has(host)) {
      this.seen.set(host, snapshot);
    }
  }

  /** 前回の take から変わったことを返し、最新の結果を次の比べる相手にする */
  take(host: string): UnseenChanges {
    const seen = this.seen.get(host);
    const latest = this.latest.get(host);
    if (!seen || !latest) {
      return { events: [], since: 0 };
    }
    this.seen.set(host, latest);
    return { events: diffDashboards(seen.categories, latest.categories), since: seen.at };
  }

  delete(host: string): void {
    this.seen.delete(host);
    this.latest.delete(host);
  }

  clear(): void {
    this.seen.clear();
    this.latest.clear();
  }
}
