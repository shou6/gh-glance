import * as vscode from 'vscode';
import { GhError } from '../github/ghClient';
import type { CategoryResult, WorkItem } from '../github/model';
import {
  ViewKind,
  categoriesForView,
  categoryDescription,
  categoryLabel,
  itemDescription,
  itemIcon,
  itemTooltip,
} from './presentation';

/** ホスト 1 つ分の取得の状態 */
export interface HostState {
  host: string;
  categories?: CategoryResult[];
  warnings: string[];
  error?: Error;
  loading: boolean;
}

export type DashboardNode =
  | { kind: 'host'; state: HostState }
  | { kind: 'category'; host: string; category: CategoryResult }
  | { kind: 'item'; host: string; categoryId: string; item: WorkItem }
  | {
      kind: 'message';
      id: string;
      text: string;
      icon: string;
      tooltip?: string;
      command?: vscode.Command;
    };

/** サイドバーの一覧。データの取得はせず、渡された状態を表示するだけ */
export class DashboardProvider implements vscode.TreeDataProvider<DashboardNode> {
  private readonly changed = new vscode.EventEmitter<DashboardNode | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private states: HostState[] = [];
  /** 行からリポジトリ名を省くか。一覧を 1 つのリポジトリに絞っている時 */
  private hideRepository = false;

  constructor(private readonly view: ViewKind) {}

  setStates(states: HostState[], hideRepository: boolean): void {
    this.states = states;
    this.hideRepository = hideRepository;
    this.changed.fire(undefined);
  }

  dispose(): void {
    this.changed.dispose();
  }

  getChildren(node?: DashboardNode): DashboardNode[] {
    if (!node) {
      if (this.states.length === 1) {
        return this.hostChildren(this.states[0]);
      }
      return this.states.map((state) => ({ kind: 'host', state }));
    }
    switch (node.kind) {
      case 'host':
        return this.hostChildren(node.state);
      case 'category':
        return node.category.items.map((item) => ({
          kind: 'item',
          host: node.host,
          categoryId: node.category.id,
          item,
        }));
      default:
        return [];
    }
  }

  getTreeItem(node: DashboardNode): vscode.TreeItem {
    const now = new Date();
    switch (node.kind) {
      case 'host': {
        const treeItem = new vscode.TreeItem(
          node.state.host,
          vscode.TreeItemCollapsibleState.Expanded
        );
        treeItem.id = 'host/' + node.state.host;
        treeItem.iconPath = new vscode.ThemeIcon('github');
        return treeItem;
      }
      case 'category': {
        const hasItems = node.category.items.length > 0;
        const treeItem = new vscode.TreeItem(
          categoryLabel(vscode.l10n.t, node.category.id),
          hasItems ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.None
        );
        treeItem.id = node.host + '/' + node.category.id;
        treeItem.description = categoryDescription(node.category);
        treeItem.iconPath = new vscode.ThemeIcon(
          node.category.id === 'reviewRequests'
            ? 'eye'
            : node.category.id.endsWith('Issues')
              ? 'issues'
              : 'git-pull-request'
        );
        treeItem.contextValue = 'category';
        return treeItem;
      }
      case 'item': {
        const { item } = node;
        const treeItem = new vscode.TreeItem(item.title, vscode.TreeItemCollapsibleState.None);
        treeItem.id = node.host + '/' + node.categoryId + '/' + item.url;
        treeItem.description = itemDescription(vscode.l10n.t, item, now, {
          hideRepository: this.hideRepository,
        });
        treeItem.tooltip = new vscode.MarkdownString(itemTooltip(vscode.l10n.t, item, now));
        const icon = itemIcon(item);
        treeItem.iconPath = new vscode.ThemeIcon(
          icon.id,
          icon.color ? new vscode.ThemeColor(icon.color) : undefined
        );
        treeItem.contextValue = item.kind;
        treeItem.command = {
          command: 'ghGlance.openDetails',
          title: vscode.l10n.t('Show Details'),
          arguments: [node],
        };
        return treeItem;
      }
      case 'message': {
        const treeItem = new vscode.TreeItem(node.text, vscode.TreeItemCollapsibleState.None);
        treeItem.id = node.id;
        treeItem.iconPath = new vscode.ThemeIcon(node.icon);
        treeItem.tooltip = node.tooltip ?? node.text;
        treeItem.command = node.command;
        return treeItem;
      }
    }
  }

  private hostChildren(state: HostState): DashboardNode[] {
    const nodes: DashboardNode[] = [];
    if (state.error) {
      nodes.push(...errorNodes(state.host, state.error));
    }
    if (!state.categories) {
      if (state.loading) {
        nodes.push({
          kind: 'message',
          id: state.host + '/loading',
          text: vscode.l10n.t('Loading...'),
          icon: 'loading~spin',
        });
      }
      return nodes;
    }
    if (state.warnings.length > 0) {
      nodes.push({
        kind: 'message',
        id: state.host + '/warnings',
        text: vscode.l10n.t('Some results could not be loaded'),
        icon: 'warning',
        tooltip: state.warnings.join('\n'),
      });
    }
    nodes.push(
      ...categoriesForView(this.view, state.categories).map(
        (category): DashboardNode => ({
          kind: 'category',
          host: state.host,
          category,
        })
      )
    );
    return nodes;
  }
}

function errorNodes(host: string, error: Error): DashboardNode[] {
  const reason = error instanceof GhError ? error.reason : 'other';
  const id = host + '/error';
  switch (reason) {
    case 'notInstalled':
      return [
        {
          kind: 'message',
          id,
          text: vscode.l10n.t('GitHub CLI (gh) was not found. Click to install it.'),
          icon: 'error',
          tooltip: error.message,
          command: {
            command: 'vscode.open',
            title: vscode.l10n.t('Install GitHub CLI'),
            arguments: [vscode.Uri.parse('https://cli.github.com/')],
          },
        },
      ];
    case 'notAuthenticated':
      return [
        {
          kind: 'message',
          id,
          text: vscode.l10n.t('Not signed in to {0}. Click to run gh auth login.', host),
          icon: 'account',
          tooltip: error.message,
          command: {
            command: 'ghGlance.signIn',
            title: vscode.l10n.t('Sign In'),
            arguments: [host],
          },
        },
      ];
    case 'rateLimited':
      return [
        {
          kind: 'message',
          id,
          text: vscode.l10n.t('GitHub API rate limit reached. Try again later.'),
          icon: 'watch',
          tooltip: error.message,
        },
      ];
    default:
      return [
        {
          kind: 'message',
          id,
          text: vscode.l10n.t('Could not load from {0}. Click to retry.', host),
          icon: 'error',
          tooltip: error.message,
          command: { command: 'ghGlance.refresh', title: vscode.l10n.t('Refresh') },
        },
      ];
  }
}
