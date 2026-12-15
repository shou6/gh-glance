import type { Translate } from '../view/presentation';

/** Issue や PR を渡せる AI。並びは設定の既定の順 */
export const AGENT_IDS = ['claudeCode', 'copilotChat', 'claudeChat', 'clipboard'] as const;
export type AgentId = (typeof AGENT_IDS)[number];

export type ClaudeCodeLaunch = 'extension' | 'terminal';
export type ClaudeChatTarget = 'web' | 'desktop';

function isAgentId(value: unknown): value is AgentId {
  return AGENT_IDS.some((id) => id === value);
}

/** 使う渡し先。知らない値と重複を除く。1 つも残らない時はすべて */
export function normalizeAgents(value: unknown): AgentId[] {
  const agents = Array.isArray(value) ? [...new Set(value.filter(isAgentId))] : [];
  return agents.length > 0 ? agents : [...AGENT_IDS];
}

/** いつも使う渡し先。ask や、使う渡し先に無い時は undefined（毎回選ぶ） */
export function normalizeDefaultAgent(
  value: unknown,
  enabled: readonly AgentId[]
): AgentId | undefined {
  return isAgentId(value) && enabled.includes(value) ? value : undefined;
}

export function normalizeClaudeCodeLaunch(value: unknown): ClaudeCodeLaunch {
  return value === 'terminal' ? 'terminal' : 'extension';
}

export function normalizeClaudeChatTarget(value: unknown): ClaudeChatTarget {
  return value === 'desktop' ? 'desktop' : 'web';
}

/** Copilot Chat のモード名（agent・ask・edit や自作のモード） */
export function normalizeCopilotMode(value: unknown): string {
  const mode = typeof value === 'string' ? value.trim() : '';
  return mode === '' ? 'agent' : mode;
}

/** 開いているフォルダーのコードを読み書きして動く渡し先か */
export function usesLocalRepository(agent: AgentId): boolean {
  return agent === 'claudeCode' || agent === 'copilotChat';
}

/** 渡し先の名前 */
export function agentLabel(t: Translate, agent: AgentId): string {
  switch (agent) {
    case 'claudeCode':
      return t('Claude Code');
    case 'copilotChat':
      return t('Copilot Chat');
    case 'claudeChat':
      return t('Claude');
    case 'clipboard':
      return t('Copy Prompt');
  }
}

/** Claude Code の拡張機能の入力欄に prompt を入れて開く URI（送信はしない） */
export function claudeCodeUri(uriScheme: string, prompt: string): string {
  return uriScheme + '://anthropic.claude-code/open?prompt=' + encodeURIComponent(prompt);
}

/** これより長い URL はブラウザーやサーバーが受け付けないことがあるので、q を付けない */
const MAX_WEB_URL_LENGTH = 8000;
/** Claude のデスクトップ版は q をこの文字数で切り詰める */
const MAX_DESKTOP_PROMPT_LENGTH = 14000;

/** Claude（Web かデスクトップ版）を開く URL と、入力欄に入るかどうか */
export function claudeChatUrl(
  target: ClaudeChatTarget,
  prompt: string
): { url: string; prefilled: boolean } {
  if (target === 'desktop') {
    return {
      url:
        'claude://claude.ai/new?q=' +
        encodeURIComponent(prompt.slice(0, MAX_DESKTOP_PROMPT_LENGTH)),
      prefilled: true,
    };
  }
  const url = 'https://claude.ai/new?q=' + encodeURIComponent(prompt);
  return url.length <= MAX_WEB_URL_LENGTH
    ? { url, prefilled: true }
    : { url: 'https://claude.ai/new', prefilled: false };
}

/** workbench.action.chat.open に渡す引数。isPartialQuery で送信せずに入力欄へ入れる */
export function copilotChatOptions(
  prompt: string,
  mode: string
): { query: string; isPartialQuery: true; mode: string } {
  return { query: prompt, isPartialQuery: true, mode };
}
