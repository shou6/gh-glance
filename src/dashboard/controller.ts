import * as vscode from 'vscode';
import { GhClient, GhError } from '../github/ghClient';
import type { CategoryResult } from '../github/model';
import { execFileRunner } from '../github/processRunner';
import { ChangeEvent, diffDashboards } from '../notify/diff';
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

/** 範囲（開いているリポジトリかすべてか）を覚えておくキー。ワークスペースごとに覚える */
const SCOPE_KEY = 'ghGlance.scope';

/** 一覧の取得、自動更新、通知、ステータスバーとバッジを受け持つ */
export class DashboardController implements vscode.Disposable {
  private config: Config = readConfig();
  private states = new Map<string, HostState>();
  /** 通知の比べる相手。一覧の範囲に関わらず、すべてのリポジトリの前回の結果 */
  private baselines = new Map<string, CategoryResult[]>();
  /** 前回の取得で一覧を絞ったリポジトリ。undefined は絞っていない */
  private scope: Map<string, string[]> | undefined;
  private timer: ReturnType<typeof setInterval> | undefined;
  private running: Promise<void> | undefined;
  /** 同じエラーを自動更新のたびに通知しないよう、前回に知らせた内容を覚える */
  private lastShownError = new Map<string, string>();
  private readonly statusBarItem: vscode.StatusBarItem;

  constructor(
    /** 先頭は PR の一覧。レビュー依頼の数のバッジはそこに付ける */
    private readonly views: { provider: DashboardProvider; treeView: vscode.TreeView<unknown> }[],
    private readonly memento: vscode.Memento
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
    void this.refresh(false);
  }

  /** 設定が変わった時に呼ぶ。ホストや条件が変われば、前回の結果は比べる相手にならない */
  reloadConfig(): void {
    this.config = readConfig();
    this.states.clear();
    this.baselines.clear();
    this.lastShownError.clear();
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
        this.baselines.delete(host);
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
          if (config.notifications) {
            this.notify(diffDashboards(this.baselines.get(host), all.value.categories));
          }
          this.baselines.set(host, all.value.categories);
        }
        if (!shown) {
          return;
        }
        const result = repos === undefined ? all : scoped;
        const previous = this.states.get(host);
        if (result.status === 'fulfilled' && result.value !== undefined) {
          const { categories, warnings } = result.value;
          this.states.set(host, { host, categories, warnings, loading: false });
          this.lastShownError.delete(host);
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
          this.showError(host, error, manual);
        }
      })
    );
    this.render();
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

  private showError(host: string, error: Error, manual: boolean): void {
    const key = (error instanceof GhError ? error.reason : 'other') + ':' + error.message;
    if (!manual && this.lastShownError.get(host) === key) {
      return;
    }
    this.lastShownError.set(host, key);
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
