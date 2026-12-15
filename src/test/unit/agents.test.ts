import * as assert from 'assert';
import {
  AGENT_IDS,
  agentLabel,
  claudeChatUrl,
  claudeCodeUri,
  copilotChatOptions,
  normalizeAgents,
  normalizeClaudeChatTarget,
  normalizeClaudeCodeLaunch,
  normalizeCopilotMode,
  normalizeDefaultAgent,
  usesLocalRepository,
} from '../../ai/agents';

function t(message: string, ...args: (string | number)[]): string {
  return message.replace(/\{(\d+)\}/g, (_, index: string) => String(args[Number(index)] ?? ''));
}

suite('normalizeAgents', () => {
  test('未設定や空の時は、すべての渡し先を既定の順で使う', () => {
    assert.deepStrictEqual(normalizeAgents(undefined), [...AGENT_IDS]);
    assert.deepStrictEqual(normalizeAgents([]), [...AGENT_IDS]);
  });

  test('知らない値と重複を除き、設定の順を保つ', () => {
    assert.deepStrictEqual(normalizeAgents(['claudeChat', 'cursor', 'claudeChat', 'copilotChat']), [
      'claudeChat',
      'copilotChat',
    ]);
  });

  test('有効な値が 1 つも無い時は、すべてを使う', () => {
    assert.deepStrictEqual(normalizeAgents(['cursor', 3]), [...AGENT_IDS]);
  });
});

suite('normalizeDefaultAgent', () => {
  test('ask や未設定の時は、毎回選ぶ（undefined）', () => {
    assert.strictEqual(normalizeDefaultAgent('ask', [...AGENT_IDS]), undefined);
    assert.strictEqual(normalizeDefaultAgent(undefined, [...AGENT_IDS]), undefined);
  });

  test('使う渡し先に含まれる時だけ、その渡し先にする', () => {
    assert.strictEqual(normalizeDefaultAgent('copilotChat', [...AGENT_IDS]), 'copilotChat');
    assert.strictEqual(normalizeDefaultAgent('copilotChat', ['claudeCode']), undefined);
  });
});

suite('ほかの AI の設定', () => {
  test('Claude Code の起動方法は extension か terminal。ほかは extension', () => {
    assert.strictEqual(normalizeClaudeCodeLaunch('terminal'), 'terminal');
    assert.strictEqual(normalizeClaudeCodeLaunch('x'), 'extension');
  });

  test('Claude の開き先は web か desktop。ほかは web', () => {
    assert.strictEqual(normalizeClaudeChatTarget('desktop'), 'desktop');
    assert.strictEqual(normalizeClaudeChatTarget(undefined), 'web');
  });

  test('Copilot Chat のモードは前後の空白を除いた名前。空なら agent', () => {
    assert.strictEqual(normalizeCopilotMode(' ask '), 'ask');
    assert.strictEqual(normalizeCopilotMode('  '), 'agent');
    assert.strictEqual(normalizeCopilotMode(1), 'agent');
  });

  test('手元のリポジトリで動くのは Claude Code と Copilot Chat', () => {
    assert.strictEqual(usesLocalRepository('claudeCode'), true);
    assert.strictEqual(usesLocalRepository('copilotChat'), true);
    assert.strictEqual(usesLocalRepository('claudeChat'), false);
    assert.strictEqual(usesLocalRepository('clipboard'), false);
  });

  test('渡し先の名前', () => {
    assert.strictEqual(agentLabel(t, 'claudeCode'), 'Claude Code');
    assert.strictEqual(agentLabel(t, 'clipboard'), 'Copy Prompt');
  });
});

suite('渡し先を開く URL とコマンドの引数', () => {
  test('Claude Code の拡張機能の URI。prompt を URL エンコードする', () => {
    assert.strictEqual(
      claudeCodeUri('vscode-insiders', 'Fix #5 & test'),
      'vscode-insiders://anthropic.claude-code/open?prompt=Fix%20%235%20%26%20test'
    );
  });

  test('Claude（Web）は claude.ai/new?q= に入れる', () => {
    assert.deepStrictEqual(claudeChatUrl('web', 'こんにちは'), {
      url: 'https://claude.ai/new?q=' + encodeURIComponent('こんにちは'),
      prefilled: true,
    });
  });

  test('Claude（Web）の URL が長すぎる時は、q を付けずに開く', () => {
    const result = claudeChatUrl('web', 'あ'.repeat(3000));
    assert.deepStrictEqual(result, { url: 'https://claude.ai/new', prefilled: false });
  });

  test('Claude のデスクトップ版は claude:// で開き、14,000 文字に切り詰める', () => {
    const result = claudeChatUrl('desktop', 'a'.repeat(15000));
    assert.ok(result.url.startsWith('claude://claude.ai/new?q='));
    assert.strictEqual(decodeURIComponent(result.url.split('?q=')[1]).length, 14000);
    assert.strictEqual(result.prefilled, true);
  });

  test('Copilot Chat は送信せずに入力欄へ入れ、モードを指定する', () => {
    assert.deepStrictEqual(copilotChatOptions('hello', 'agent'), {
      query: 'hello',
      isPartialQuery: true,
      mode: 'agent',
    });
  });
});
