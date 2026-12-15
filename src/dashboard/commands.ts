import * as vscode from 'vscode';
import { askAi } from '../ai/handoff';
import { GhError } from '../github/ghClient';
import type { WorkItem } from '../github/model';
import type { DashboardNode } from '../view/dashboardProvider';
import { buildCheckoutCommand, itemDescription, itemIcon } from '../view/presentation';
import type { DashboardController } from './controller';
import type { ScopeMode } from './scope';

/** 一覧の行から渡された引数を、Issue または PR として取り出す */
function itemOf(arg: unknown): WorkItem | undefined {
  if (typeof arg !== 'object' || arg === null) {
    return undefined;
  }
  const node = arg as Partial<DashboardNode>;
  return node.kind === 'item' && 'item' in node ? node.item : undefined;
}

/** 端末に送るので、ホスト名の形だけを受け付ける */
function isHostName(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9.-]+(:\d+)?$/.test(value);
}

export function registerCommands(controller: DashboardController): vscode.Disposable[] {
  return [
    vscode.commands.registerCommand('ghGlance.refresh', () => controller.refresh(true)),

    vscode.commands.registerCommand('ghGlance.openInBrowser', async (arg: unknown) => {
      const item = itemOf(arg);
      if (item) {
        await vscode.env.openExternal(vscode.Uri.parse(item.url));
      }
    }),

    vscode.commands.registerCommand('ghGlance.copyUrl', async (arg: unknown) => {
      const item = itemOf(arg);
      if (item) {
        await vscode.env.clipboard.writeText(item.url);
        vscode.window.setStatusBarMessage(vscode.l10n.t('Copied {0}', item.url), 3000);
      }
    }),

    vscode.commands.registerCommand('ghGlance.checkoutPullRequest', async (arg: unknown) => {
      const item = itemOf(arg);
      const command = item ? buildCheckoutCommand(item.url) : undefined;
      if (!item || !command) {
        return;
      }
      const folders = vscode.workspace.workspaceFolders ?? [];
      const folder =
        folders.length > 1
          ? await vscode.window.showWorkspaceFolderPick({
              placeHolder: vscode.l10n.t(
                'Select the repository folder to check out {0} in',
                item.repository
              ),
            })
          : folders[0];
      if (!folder) {
        if (folders.length === 0) {
          void vscode.window.showWarningMessage(
            vscode.l10n.t('Open the repository folder to check out the pull request.')
          );
        }
        return;
      }
      // 作業ツリーを変えるので、実行の様子と結果が見えるよう端末で動かす
      const terminal = vscode.window.createTerminal({ name: 'GH Glance', cwd: folder.uri });
      terminal.show();
      terminal.sendText(command);
    }),

    vscode.commands.registerCommand('ghGlance.signIn', async (arg: unknown) => {
      const hosts = controller.currentConfig.hosts;
      const host = isHostName(arg)
        ? arg
        : hosts.length > 1
          ? await vscode.window.showQuickPick(hosts, {
              placeHolder: vscode.l10n.t('Select the host to sign in to'),
            })
          : hosts[0];
      if (!isHostName(host)) {
        return;
      }
      const terminal = vscode.window.createTerminal({ name: 'GH Glance' });
      terminal.show();
      terminal.sendText('gh auth login --hostname ' + host);
    }),

    vscode.commands.registerCommand('ghGlance.search', () => search(controller)),

    vscode.commands.registerCommand('ghGlance.selectScope', () => selectScope(controller)),

    vscode.commands.registerCommand('ghGlance.askAi', (arg: unknown) => askAi(controller, arg)),
  ];
}

interface ScopePick extends vscode.QuickPickItem {
  mode: ScopeMode;
}

/** 一覧の範囲を、開いているリポジトリとすべてから選ぶ */
async function selectScope(controller: DashboardController): Promise<void> {
  const current = controller.scopeMode;
  const picks: ScopePick[] = [
    {
      mode: 'workspace',
      label: vscode.l10n.t('Repositories Open in This Window'),
      description: vscode.l10n.t('Shows all repositories when no repository folder is open'),
    },
    { mode: 'all', label: vscode.l10n.t('All Repositories') },
  ].map(
    (pick): ScopePick => ({
      ...pick,
      mode: pick.mode as ScopeMode,
      label: (pick.mode === current ? '$(check) ' : '$(blank) ') + pick.label,
    })
  );
  const picked = await vscode.window.showQuickPick(picks, {
    placeHolder: vscode.l10n.t('Select which repositories to list'),
  });
  if (picked && picked.mode !== current) {
    await controller.setScopeMode(picked.mode);
  }
}

interface ResultPick extends vscode.QuickPickItem {
  url: string;
}

let lastKeyword = '';

/** PR と Issue をまたいでキーワードで探し、選んだものをブラウザで開く */
async function search(controller: DashboardController): Promise<void> {
  const config = controller.currentConfig;
  const host =
    config.hosts.length > 1
      ? await vscode.window.showQuickPick(config.hosts, {
          placeHolder: vscode.l10n.t('Select the host to search'),
        })
      : config.hosts[0];
  if (!host) {
    return;
  }
  const keyword = await vscode.window.showInputBox({
    title: vscode.l10n.t('Search Issues and Pull Requests'),
    prompt: vscode.l10n.t(
      'Keywords and GitHub search qualifiers. Without qualifiers, only items involving you are searched.'
    ),
    placeHolder: vscode.l10n.t('e.g. timeout is:open repo:owner/name'),
    value: lastKeyword,
  });
  if (keyword === undefined || keyword.trim() === '') {
    return;
  }
  lastKeyword = keyword;

  const quickPick = vscode.window.createQuickPick<ResultPick>();
  quickPick.title = vscode.l10n.t('Search results for "{0}"', keyword.trim());
  quickPick.busy = true;
  quickPick.matchOnDescription = true;
  quickPick.placeholder = vscode.l10n.t('Searching...');
  quickPick.onDidAccept(() => {
    const picked = quickPick.selectedItems[0];
    if (picked) {
      void vscode.env.openExternal(vscode.Uri.parse(picked.url));
    }
    quickPick.hide();
  });
  quickPick.onDidHide(() => quickPick.dispose());
  quickPick.show();

  try {
    const now = new Date();
    const result = await controller.client.search(
      host,
      keyword,
      config.extraQualifiers,
      config.maxItems
    );
    quickPick.items = result.items.map((item) => ({
      label: '$(' + itemIcon(item).id + ') ' + item.title,
      description: itemDescription(vscode.l10n.t, item, now),
      url: item.url,
    }));
    quickPick.placeholder =
      result.items.length === 0
        ? vscode.l10n.t('No issues or pull requests found')
        : vscode.l10n.t(
            '{0} of {1} results. Select one to open it in the browser.',
            result.items.length,
            result.totalCount
          );
  } catch (err) {
    quickPick.hide();
    const message = err instanceof GhError || err instanceof Error ? err.message : String(err);
    void vscode.window.showWarningMessage(vscode.l10n.t('GH Glance: search failed: {0}', message));
  } finally {
    quickPick.busy = false;
  }
}
