import * as vscode from 'vscode';
import { GhClient, GhError } from '../github/ghClient';
import type { CategoryResult } from '../github/model';
import { execFileRunner } from '../github/processRunner';
import { ChangeEvent, diffDashboards } from '../notify/diff';
import { DashboardProvider, HostState } from '../view/dashboardProvider';
import { notificationMessage, summarize } from '../view/presentation';
import { Config, readConfig } from './config';

/** 一度にこれより多く変化した時は、まとめて 1 つの通知にする */
const MAX_SEPARATE_NOTIFICATIONS = 3;

/** 一覧の取得、自動更新、通知、ステータスバーとバッジを受け持つ */
export class DashboardController implements vscode.Disposable {
  private config: Config = readConfig();
  private states = new Map<string, HostState>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private running: Promise<void> | undefined;
  /** 同じエラーを自動更新のたびに通知しないよう、前回に知らせた内容を覚える */
  private lastShownError = new Map<string, string>();
  private readonly statusBarItem: vscode.StatusBarItem;

  constructor(
    private readonly provider: DashboardProvider,
    private readonly treeView: vscode.TreeView<unknown>
  ) {
    this.statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
    this.statusBarItem.command = 'ghGlance.dashboard.focus';
    this.statusBarItem.name = 'GH Glance';
  }

  get client(): GhClient {
    return new GhClient(execFileRunner, this.config.ghPath);
  }

  get currentConfig(): Config {
    return this.config;
  }

  start(): void {
    this.applyConfig();
    void this.refresh(false);
  }

  /** 設定が変わった時に呼ぶ。ホストや条件が変われば、前回の結果は比べる相手にならない */
  reloadConfig(): void {
    this.config = readConfig();
    this.states.clear();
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
      }
    }
    this.render();
  }

  private async load(manual: boolean): Promise<void> {
    const config = this.config;
    const client = this.client;
    for (const host of config.hosts) {
      const state = this.states.get(host) ?? { host, warnings: [], loading: false };
      this.states.set(host, { ...state, loading: true });
    }
    this.render();

    await Promise.all(
      config.hosts.map(async (host) => {
        const previous = this.states.get(host);
        try {
          const { categories, warnings } = await client.fetchDashboard(host, config);
          if (config.notifications) {
            this.notify(diffDashboards(previous?.categories, categories));
          }
          this.states.set(host, { host, categories, warnings, loading: false });
          this.lastShownError.delete(host);
        } catch (err) {
          const error = err instanceof Error ? err : new Error(String(err));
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

  private render(): void {
    const states = this.config.hosts.map(
      (host) => this.states.get(host) ?? { host, warnings: [], loading: false }
    );
    this.provider.setStates(states);

    const loaded = states.flatMap((s) => s.categories ?? []);
    const summary = summarize(mergeByCategory(loaded));
    this.treeView.badge =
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
            void vscode.commands.executeCommand('ghGlance.dashboard.focus');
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
