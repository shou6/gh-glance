import * as vscode from 'vscode';
import {
  AgentId,
  ClaudeChatTarget,
  ClaudeCodeLaunch,
  normalizeAgents,
  normalizeClaudeChatTarget,
  normalizeClaudeCodeLaunch,
  normalizeCopilotMode,
  normalizeDefaultAgent,
} from '../ai/agents';
import type { DashboardOptions } from '../github/model';
import type { PanelActions } from '../view/detailHtml';
import { normalizeHosts, normalizeMaxItems, normalizeRefreshMinutes } from '../settings';

/** ghGlance.* の設定をまとめて読む */
export interface Config extends DashboardOptions {
  hosts: string[];
  ghPath: string;
  refreshMinutes: number;
  notifications: boolean;
  statusBar: boolean;
}

export function readConfig(): Config {
  const config = vscode.workspace.getConfiguration('ghGlance');
  const ghPath = config.get<string>('ghPath', 'gh').trim();
  return {
    hosts: normalizeHosts(config.get<unknown>('hosts')),
    ghPath: ghPath === '' ? 'gh' : ghPath,
    refreshMinutes: normalizeRefreshMinutes(config.get<unknown>('refreshInterval')),
    maxItems: normalizeMaxItems(config.get<unknown>('maxItems')),
    extraQualifiers: config.get<string>('extraQualifiers', ''),
    includeTeamReviewRequests: config.get<boolean>('includeTeamReviewRequests', true),
    notifications: config.get<boolean>('notifications.enabled', true),
    statusBar: config.get<boolean>('statusBar.enabled', true),
  };
}

/** ghGlance.detailPanel.* の設定。詳細パネルで GitHub を変える操作を、1 つずつオンにする */
export function readPanelActions(): PanelActions {
  const config = vscode.workspace.getConfiguration('ghGlance.detailPanel');
  return {
    comment: config.get<boolean>('comment', false),
    review: config.get<boolean>('review', false),
    merge: config.get<boolean>('merge', false),
    closeReopen: config.get<boolean>('closeReopen', false),
    labels: config.get<boolean>('labels', false),
    reviewers: config.get<boolean>('reviewers', false),
    assignees: config.get<boolean>('assignees', false),
    titleAndDraft: config.get<boolean>('titleAndDraft', false),
    reviewThreads: config.get<boolean>('reviewThreads', false),
  };
}

/** ghGlance.ai.* の設定 */
export interface AiConfig {
  agents: AgentId[];
  /** undefined の時は毎回選ぶ */
  defaultAgent: AgentId | undefined;
  claudeCodeLaunch: ClaudeCodeLaunch;
  claudeCodeCommand: string;
  copilotMode: string;
  claudeChatTarget: ClaudeChatTarget;
  instructions: string;
  includeDetails: boolean;
}

export function readAiConfig(): AiConfig {
  const config = vscode.workspace.getConfiguration('ghGlance.ai');
  const agents = normalizeAgents(config.get<unknown>('agents'));
  const command = config.get<string>('claudeCode.command', 'claude').trim();
  return {
    agents,
    defaultAgent: normalizeDefaultAgent(config.get<unknown>('defaultAgent'), agents),
    claudeCodeLaunch: normalizeClaudeCodeLaunch(config.get<unknown>('claudeCode.launch')),
    claudeCodeCommand: command === '' ? 'claude' : command,
    copilotMode: normalizeCopilotMode(config.get<unknown>('copilotChat.mode')),
    claudeChatTarget: normalizeClaudeChatTarget(config.get<unknown>('claudeChat.target')),
    instructions: config.get<string>('instructions', ''),
    includeDetails: config.get<boolean>('includeDetails', true),
  };
}
