import * as vscode from 'vscode';
import { GhClient, GhError } from '../github/ghClient';
import type { CategoryResult } from '../github/model';
import { execFileRunner } from '../github/processRunner';
import { ChangeTracker } from '../notify/changeTracker';
import type { ChangeEvent } from '../notify/diff';
import type { NotificationGate } from '../notify/gate';
import { DashboardProvider, HostState } from '../view/dashboardProvider';
import { notificationMessage, summarize } from '../view/presentation';
import { workspaceRepos } from '../git/workspaceRemotes';
import { Config, readConfig } from './config';
import {
  ScopeMode,
  isSingleRepository,
  normalizeScopeMode,
  repoQualifiers,
  resolveScope,
} from './scope';

/** 一度にこれより多く変化した時は、まとめて 1 つの通知にする */
const MAX_SEPARATE_NOTIFICATIONS = 3;

/** 起動した直後のエラーは、この時間の間に同じものを知らせていれば知らせない。同時に開いた別のウィンドウと重ねないため */
const STARTUP_ERROR_WINDOW_MS = 60 * 60_000;

/** 範囲（開いているリポジトリかすべてか）を覚えておくキー。ワークスペースごとに覚える */
const SCOPE_KEY = 'ghGlance.scope';

/** 一覧の取得、自動更新、通知、ステータスバーとバッジを受け持つ */
export class DashboardController implements vscode.Disposable {
  private config: Config = readConfig();
  private states = new Map<string, HostState>();
  /** 通知の比べる相手。一覧の範囲に関わらず、すべてのリポジトリの前回の結果 */
  private readonly changes = new ChangeTracker();
  /** 前回の取得で一覧を絞ったリポジトリ。undefined は絞っていない */
  private scope: Map<string, string[]> | undefined;
  private timer: ReturnType<typeof setInterval> | undefined;
  private running: Promise<void> | undefined;
  /** ホストごとに、最後に取得できた日時。これより後に知らせたエラーは、自動更新では知らせ直さない */
  private readonly lastLoadedAt = new Map<string, number>();
  /** まだ取得できていないホストで、lastLoadedAt の代わりに使う日時 */
  private errorsSince = Date.now() - STARTUP_ERROR_WINDOW_MS;
  private readonly statusBarItem: vscode.StatusBarItem;

  constructor(
    /** 先頭は PR の一覧。レビュー依頼の数のバッジはそこに付ける */
    private readonly views: { provider: DashboardProvider; treeView: vscode.TreeView<unknown> }[],
    private readonly memento: vscode.Memento,
    private readonly gate: NotificationGate
  ) {
    this.statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
    this.statusBarItem.command = 'ghGlance.pullRequests.focus';
    this.statusBarItem.name = 'GH Glance';
  }

  get client(): GhClient {
    return new GhClient(execFileRunner, this.config.ghPath);
  }

  get currentConfig(): Config {
    return this.config;
  }

  get scopeMode(): ScopeMode {
    return normalizeScopeMode(this.memento.get(SCOPE_KEY));
  }

  /** 一覧の範囲を切り替える。通知の比べる相手はすべてのリポジトリの結果なので残す */
  async setScopeMode(mode: ScopeMode): Promise<void> {
    await this.memento.update(SCOPE_KEY, mode);
    this.states.clear();
    void this.refresh(false);
  }

  /** 開いているフォルダーが変わった時に呼ぶ */
  workspaceChanged(): void {
    if (this.scopeMode === 'workspace') {
      this.states.clear();
      void this.refresh(false);
    }
  }

  start(): void {
    this.applyConfig();
    void this.gate.cleanUp();
    if (vscode.window.state.focused) {
      void this.gate.markFocused();
    }
    void this.refresh(false);
  }

  /** ウィンドウが前面に来た時に呼ぶ。裏にある間に知らせなかったことを、ここで知らせる */
  async windowFocused(): Promise<void> {
    await this.gate.markFocused();
    await this.notifyChanges();
    for (const host of this.shownHosts()) {
      const error = this.states.get(host)?.error;
      if (error) {
        await this.showError(host, error, false);
      }
    }
  }

  /** 設定が変わった時に呼ぶ。ホストや条件が変われば、前回の結果は比べる相手にならない */
  reloadConfig(): void {
    this.config = readConfig();
    this.states.clear();
    this.changes.clear();
    this.lastLoadedAt.clear();
    this.errorsSince = Date.now();
    this.applyConfig();
    void this.refresh(false);
  }

  /** 取得中に呼ばれた時は、走っている取得を待つ */
  refresh(manual: boolean): Promise<void> {
    if (!this.running) {
      this.running = this.load(manual).finally(() => {
        this.running = undefined;
      });
    }
    return this.running;
  }

  dispose(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
    this.statusBarItem.dispose();
  }

  private applyConfig(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    if (this.config.refreshMinutes > 0) {
      this.timer = setInterval(() => void this.refresh(false), this.config.refreshMinutes * 60_000);
    }
    for (const host of [...this.states.keys()]) {
      if (!this.config.hosts.includes(host)) {
        this.states.delete(host);
        this.changes.delete(host);
      }
    }
    this.render();
  }

  private async load(manual: boolean): Promise<void> {
    const config = this.config;
    const client = this.client;
    const scope = resolveScope(this.scopeMode, await workspaceRepos(), config.hosts);
    this.scope = scope;
    const shownHosts = this.shownHosts();
    for (const host of shownHosts) {
      const state = this.states.get(host) ?? { host, warnings: [], loading: false };
      this.states.set(host, { ...state, loading: true });
    }
    this.render();

    const startedAt = Date.now();
    await Promise.all(
      config.hosts.map(async (host) => {
        const repos = scope?.get(host);
        const shown = shownHosts.includes(host);
        // 通知はリポジトリを絞らずに比べる。一覧も絞らない時は、同じ結果を使い回す
        const [scoped, all] = await Promise.allSettled([
          shown && repos !== undefined
            ? client.fetchDashboard(host, {
                ...config,
                extraQualifiers: [config.extraQualifiers.trim(), repoQualifiers(repos)]
                  .filter((part) => part !== '')
                  .join(' '),
              })
            : Promise.resolve(undefined),
          scope === undefined || config.notifications
            ? client.fetchDashboard(host, config)
            : Promise.resolve(undefined),
        ]);
        if (all.status === 'fulfilled' && all.value !== undefined) {
          this.changes.update(host, all.value.categories, startedAt);
        }
        if (!shown) {
          return;
        }
        const result = repos === undefined ? all : scoped;
        const previous = this.states.get(host);
        if (result.status === 'fulfilled' && result.value !== undefined) {
          const { categories, warnings } = result.value;
          this.states.set(host, { host, categories, warnings, loading: false });
          this.lastLoadedAt.set(host, startedAt);
          await this.gate.release(this.notInstalledKey());
          await this.gate.release(notAuthenticatedKey(host));
        } else {
          const reason = result.status === 'rejected' ? result.reason : undefined;
          const error = reason instanceof Error ? reason : new Error(String(reason));
          this.states.set(host, {
            host,
            categories: previous?.categories,
            warnings: [],
            error,
            loading: false,
          });
        }
      })
    );
    this.render();

    await this.notifyChanges();
    for (const host of this.shownHosts()) {
      const error = this.states.get(host)?.error;
      if (error) {
        await this.showError(host, error, manual);
      }
    }
  }

  /** 一覧に出すホスト。リポジトリで絞る時は、開いているリポジトリのあるホストだけ */
  private shownHosts(): string[] {
    const scope = this.scope;
    return scope === undefined
      ? this.config.hosts
      : this.config.hosts.filter((host) => scope.has(host));
  }

  private render(): void {
    const states = this.shownHosts().map(
      (host) => this.states.get(host) ?? { host, warnings: [], loading: false }
    );
    const description =
      this.scope === undefined
        ? vscode.l10n.t('All Repositories')
        : [...this.scope.values()].flat().join(', ');
    for (const view of this.views) {
      view.provider.setStates(states, isSingleRepository(this.scope));
      view.treeView.description = description;
    }

    const loaded = states.flatMap((s) => s.categories ?? []);
    const summary = summarize(mergeByCategory(loaded));
    this.views[0].treeView.badge =
      summary.reviewRequests > 0
        ? {
            value: summary.reviewRequests,
            tooltip: vscode.l10n.t('{0} review requests', summary.reviewRequests),
          }
        : undefined;

    if (!this.config.statusBar || loaded.length === 0) {
      this.statusBarItem.hide();
      return;
    }
    this.statusBarItem.text =
      '$(eye) ' + summary.reviewRequests + '  $(git-pull-request) ' + summary.needsAttention;
    this.statusBarItem.tooltip = vscode.l10n.t(
      '{0} review requests, {1} of your pull requests need attention',
      summary.reviewRequests,
      summary.needsAttention
    );
    this.statusBarItem.backgroundColor =
      summary.needsAttention > 0
        ? new vscode.ThemeColor('statusBarItem.warningBackground')
        : undefined;
    this.statusBarItem.show();
  }

  /** 知らせるのは、最後に前面にあったウィンドウだけにする。ほかのウィンドウは、前面に来た時に知らせる */
  private async shouldNotify(): Promise<boolean> {
    return vscode.window.state.focused || (await this.gate.isLastFocused());
  }

  /** 前回に知らせた時から変わったことのうち、ほかのウィンドウが知らせていないものを知らせる */
  private async notifyChanges(): Promise<void> {
    if (this.config.notifications && !(await this.shouldNotify())) {
      return;
    }
    // 取得の終わりとウィンドウの切り替えが重なっても 2 度知らせないよう、待たずにすべて取り出す
    const unseen = this.changes.hosts.map((host) => this.changes.take(host));
    if (!this.config.notifications) {
      return;
    }
    for (const { events, since } of unseen) {
      const unclaimed: ChangeEvent[] = [];
      for (const event of events) {
        if (await this.gate.claim(event.type + ':' + event.item.url, since)) {
          unclaimed.push(event);
        }
      }
      this.notify(unclaimed);
    }
  }

  private notify(events: ChangeEvent[]): void {
    if (events.length === 0) {
      return;
    }
    if (events.length > MAX_SEPARATE_NOTIFICATIONS) {
      const show = vscode.l10n.t('Show');
      void vscode.window
        .showInformationMessage(
          vscode.l10n.t('{0} updates on your issues and pull requests', events.length),
          show
        )
        .then((choice) => {
          if (choice === show) {
            void vscode.commands.executeCommand('ghGlance.pullRequests.focus');
          }
        });
      return;
    }
    for (const event of events) {
      const open = vscode.l10n.t('Open in Browser');
      const message = notificationMessage(vscode.l10n.t, event);
      const shown =
        event.type === 'checksFailed' || event.type === 'changesRequested'
          ? vscode.window.showWarningMessage(message, open)
          : vscode.window.showInformationMessage(message, open);
      void shown.then((choice) => {
        if (choice === open) {
          void vscode.env.openExternal(vscode.Uri.parse(event.item.url));
        }
      });
    }
  }

  /** gh の場所の設定を変えても見つからない時は、もう一度知らせる */
  private notInstalledKey(): string {
    return 'notInstalled:' + this.config.ghPath;
  }

  /**
   * エラーを知らせると記録し、まだ知らせていなければ true を返す。
   * gh の準備の案内は一覧にも出し続けるので、解決するまで 1 度だけにする
   */
  private claimError(host: string, error: Error): Promise<boolean> {
    const reason = error instanceof GhError ? error.reason : 'other';
    if (reason === 'notInstalled') {
      return this.gate.claimOnce(this.notInstalledKey());
    }
    if (reason === 'notAuthenticated') {
      return this.gate.claimOnce(notAuthenticatedKey(host));
    }
    return this.gate.claim(
      ['error', host, reason, error.message].join(':'),
      this.lastLoadedAt.get(host) ?? this.errorsSince
    );
  }

  /** 手動の更新では、知らせたことがあっても必ず知らせる */
  private async showError(host: string, error: Error, manual: boolean): Promise<void> {
    if (!manual && !(await this.shouldNotify())) {
      return;
    }
    if (!(await this.claimError(host, error)) && !manual) {
      return;
    }
    if (error instanceof GhError && error.reason === 'notAuthenticated') {
      const signIn = vscode.l10n.t('Sign In');
      void vscode.window
        .showWarningMessage(
          vscode.l10n.t('GH Glance: not signed in to {0} with GitHub CLI.', host),
          signIn
        )
        .then((choice) => {
          if (choice === signIn) {
            void vscode.commands.executeCommand('ghGlance.signIn', host);
          }
        });
      return;
    }
    if (error instanceof GhError && error.reason === 'notInstalled') {
      void vscode.window.showWarningMessage(
        vscode.l10n.t(
          'GH Glance: GitHub CLI (gh) was not found. Install it or set ghGlance.ghPath.'
        )
      );
      return;
    }
    void vscode.window.showWarningMessage(
      vscode.l10n.t('GH Glance: could not load from {0}: {1}', host, error.message)
    );
  }
}

function notAuthenticatedKey(host: string): string {
  return 'notAuthenticated:' + host;
}

/** 複数のホストの結果を、一覧の種類ごとに足し合わせる（件数の集計用） */
function mergeByCategory(categories: CategoryResult[]): CategoryResult[] {
  const merged = new Map<string, CategoryResult>();
  for (const category of categories) {
    const current = merged.get(category.id);
    merged.set(
      category.id,
      current
        ? {
            id: category.id,
            items: [...current.items, ...category.items],
            totalCount: current.totalCount + category.totalCount,
          }
        : category
    );
  }
  return [...merged.values()];
}
