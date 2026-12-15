import * as vscode from 'vscode';
import type { AiConfig } from '../dashboard/config';
import { readAiConfig } from '../dashboard/config';
import type { DashboardController } from '../dashboard/controller';
import { matchFolders, parseGitRemotes, repoFromItemUrl } from '../git/remotes';
import type { ItemContext } from '../github/itemContext';
import type { CategoryId, WorkItem } from '../github/model';
import { execFileRunner } from '../github/processRunner';
import type { DashboardNode } from '../view/dashboardProvider';
import {
  AgentId,
  agentLabel,
  claudeChatUrl,
  claudeCodeUri,
  copilotChatOptions,
  usesLocalRepository,
} from './agents';
import { buildPrompt, promptRole } from './prompt';

const CLAUDE_CODE_EXTENSION = 'anthropic.claude-code';

type ItemNode = Extract<DashboardNode, { kind: 'item' }>;

function itemNodeOf(arg: unknown): ItemNode | undefined {
  if (typeof arg !== 'object' || arg === null) {
    return undefined;
  }
  const node = arg as Partial<DashboardNode>;
  return node.kind === 'item' && 'item' in node ? (node as ItemNode) : undefined;
}

const AGENT_ICONS: Record<AgentId, string> = {
  claudeCode: '$(terminal)',
  copilotChat: '$(copilot)',
  claudeChat: '$(comment-discussion)',
  clipboard: '$(copy)',
};

function agentDetail(agent: AgentId): string {
  switch (agent) {
    case 'claudeCode':
    case 'copilotChat':
      return vscode.l10n.t('Works on the repository open in this window');
    case 'claudeChat':
      return vscode.l10n.t('Chat without access to the repository');
    case 'clipboard':
      return vscode.l10n.t('Paste it into any AI tool');
  }
}

interface AgentPick extends vscode.QuickPickItem {
  agent: AgentId | 'settings';
}

/** 渡し先を選ぶ。設定でいつも使う渡し先が決まっている時は聞かない */
async function pickAgent(config: AiConfig, item: WorkItem): Promise<AgentId | undefined> {
  if (config.defaultAgent !== undefined) {
    return config.defaultAgent;
  }
  const picks: AgentPick[] = config.agents.map((agent) => ({
    label: AGENT_ICONS[agent] + ' ' + agentLabel(vscode.l10n.t, agent),
    detail: agentDetail(agent),
    agent,
  }));
  picks.push(
    { label: '', kind: vscode.QuickPickItemKind.Separator, agent: 'settings' },
    { label: '$(gear) ' + vscode.l10n.t('Configure AI Agents...'), agent: 'settings' }
  );
  const picked = await vscode.window.showQuickPick(picks, {
    title: vscode.l10n.t('Ask AI about {0}#{1}', item.repository, item.number),
    placeHolder: vscode.l10n.t('Select where to send the prompt'),
  });
  if (picked?.agent === 'settings') {
    await vscode.commands.executeCommand('workbench.action.openSettings', 'ghGlance.ai');
    return undefined;
  }
  return picked?.agent;
}

/** 本文やレビューコメントを取る。失敗しても、一覧にある情報だけで続ける */
async function fetchContext(
  controller: DashboardController,
  host: string,
  item: WorkItem
): Promise<ItemContext | undefined> {
  try {
    return await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: vscode.l10n.t('Reading {0}#{1} from GitHub...', item.repository, item.number),
      },
      () => controller.client.fetchItemContext(host, item.url)
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    void vscode.window.showWarningMessage(
      vscode.l10n.t(
        'GH Glance: could not read the details, so the prompt has only the title and link: {0}',
        message
      )
    );
    return undefined;
  }
}

async function copyPrompt(prompt: string, item: WorkItem): Promise<void> {
  await vscode.env.clipboard.writeText(prompt);
  vscode.window.setStatusBarMessage(
    vscode.l10n.t('Copied the prompt for {0}#{1}', item.repository, item.number),
    4000
  );
}

async function remotesOf(folder: vscode.WorkspaceFolder) {
  try {
    const result = await execFileRunner('git', ['-C', folder.uri.fsPath, 'remote', '-v']);
    return result.code === 0 ? parseGitRemotes(result.stdout) : [];
  } catch {
    // git が無い時など。一致しないものとして扱う
    return [];
  }
}

/**
 * AI が作業するフォルダー。Issue や PR のリポジトリを開いていない時は、続けるか確かめる。
 * undefined の時は渡すのをやめた（プロンプトのコピーに切り替えた時も含む）
 */
async function resolveFolder(
  item: WorkItem,
  prompt: string,
  agent: AgentId
): Promise<vscode.WorkspaceFolder | undefined> {
  const folders = vscode.workspace.workspaceFolders ?? [];
  const copy = vscode.l10n.t('Copy Prompt');
  if (folders.length === 0) {
    const choice = await vscode.window.showWarningMessage(
      vscode.l10n.t(
        'Open the folder of {0} so that {1} can work on it.',
        item.repository,
        agentLabel(vscode.l10n.t, agent)
      ),
      copy
    );
    if (choice === copy) {
      await copyPrompt(prompt, item);
    }
    return undefined;
  }
  const repo = repoFromItemUrl(item.url);
  const withRemotes = await Promise.all(
    folders.map(async (folder) => ({ folder, remotes: await remotesOf(folder) }))
  );
  const matched = repo === undefined ? [] : matchFolders(withRemotes, repo);
  if (matched.length > 0) {
    return matched[0];
  }
  const anyway = vscode.l10n.t('Hand Off Anyway');
  const choice = await vscode.window.showWarningMessage(
    vscode.l10n.t('{0} is not open in this window.', item.repository),
    {
      modal: true,
      detail: vscode.l10n.t(
        '{0} will work on the folder that is open now. To work on {1}, open its folder first.',
        agentLabel(vscode.l10n.t, agent),
        item.repository
      ),
    },
    anyway,
    copy
  );
  if (choice === copy) {
    await copyPrompt(prompt, item);
  }
  return choice === anyway ? folders[0] : undefined;
}

/** 端末で Claude Code を起動する。プロンプトは引数で渡すので、起動するとすぐ送られる */
function startClaudeCodeInTerminal(
  config: AiConfig,
  folder: vscode.WorkspaceFolder,
  prompt: string
): void {
  const terminal = vscode.window.createTerminal({
    name: 'Claude Code',
    cwd: folder.uri,
    shellPath: config.claudeCodeCommand,
    shellArgs: [prompt],
  });
  terminal.show();
}

async function sendToClaudeCode(
  config: AiConfig,
  folder: vscode.WorkspaceFolder,
  prompt: string
): Promise<void> {
  if (config.claudeCodeLaunch === 'terminal') {
    startClaudeCodeInTerminal(config, folder, prompt);
    return;
  }
  if (vscode.extensions.getExtension(CLAUDE_CODE_EXTENSION) === undefined) {
    void vscode.window.showInformationMessage(
      vscode.l10n.t(
        'The Claude Code extension is not installed, so Claude Code was started in the terminal.'
      )
    );
    startClaudeCodeInTerminal(config, folder, prompt);
    return;
  }
  // 拡張機能の URI で、新しい会話の入力欄に入れて開く（送信はしない）
  await vscode.env.openExternal(
    vscode.Uri.parse(claudeCodeUri(vscode.env.uriScheme, prompt), true)
  );
}

async function sendToCopilotChat(config: AiConfig, item: WorkItem, prompt: string): Promise<void> {
  try {
    await vscode.commands.executeCommand(
      'workbench.action.chat.open',
      copilotChatOptions(prompt, config.copilotMode)
    );
  } catch (err) {
    await vscode.env.clipboard.writeText(prompt);
    const message = err instanceof Error ? err.message : String(err);
    void vscode.window.showWarningMessage(
      vscode.l10n.t(
        'Could not open Copilot Chat, so the prompt for {0}#{1} was copied: {2}',
        item.repository,
        item.number,
        message
      )
    );
  }
}

async function sendToClaudeChat(config: AiConfig, prompt: string): Promise<void> {
  // 入力欄に入らなかった時のために、先にコピーしておく
  await vscode.env.clipboard.writeText(prompt);
  const { url, prefilled } = claudeChatUrl(config.claudeChatTarget, prompt);
  await vscode.env.openExternal(vscode.Uri.parse(url, true));
  void vscode.window.showInformationMessage(
    prefilled
      ? vscode.l10n.t(
          'Opened Claude with the prompt. If the message box is empty, paste it from the clipboard.'
        )
      : vscode.l10n.t(
          'Opened Claude. The prompt is too long for the link, so paste it from the clipboard.'
        )
  );
}

/** 一覧の Issue や PR を、設定した AI に渡す */
export async function askAi(controller: DashboardController, arg: unknown): Promise<void> {
  const node = itemNodeOf(arg);
  if (node === undefined) {
    return;
  }
  const { item, host } = node;
  const config = readAiConfig();
  const agent = await pickAgent(config, item);
  if (agent === undefined) {
    return;
  }
  const context = config.includeDetails ? await fetchContext(controller, host, item) : undefined;
  const prompt = buildPrompt(vscode.l10n.t, {
    item,
    role: promptRole(node.categoryId as CategoryId, item),
    context,
    repoAccess: agent !== 'claudeChat',
    instructions: config.instructions,
  });

  if (!usesLocalRepository(agent)) {
    if (agent === 'claudeChat') {
      await sendToClaudeChat(config, prompt);
    } else {
      await copyPrompt(prompt, item);
    }
    return;
  }
  const folder = await resolveFolder(item, prompt, agent);
  if (folder === undefined) {
    return;
  }
  if (agent === 'claudeCode') {
    await sendToClaudeCode(config, folder, prompt);
  } else {
    await sendToCopilotChat(config, item, prompt);
  }
}
