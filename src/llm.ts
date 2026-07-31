// Local LLM client (OpenAI-compatible). Talks to llama.cpp server at 127.0.0.1:8080.
import { getConfig } from './config';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: ToolCall[];
  name?: string;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface ToolDef {
  type: 'function';
  function: { name: string; description: string; parameters: any };
}

const SYSTEM = `You are a software engineering agent operating inside an isolated git worktree.
You complete GitHub issues autonomously. Always reason step by step. Use tools to investigate,
edit, and verify. Never edit files outside the worktree. When done, call open_pr, then stop.
If you are unsure, call ask_user. Be concise.`;

export async function chat(
  messages: ChatMessage[],
  tools: ToolDef[],
  onToken?: (t: string) => void,
): Promise<ChatMessage> {
  const { llmBaseUrl, llmModel } = getConfig();
  const url = `${llmBaseUrl.replace(/\/$/, '')}/chat/completions`;

  const body: any = {
    model: llmModel,
    messages,
    tools,
    tool_choice: 'auto',
    temperature: 0.2,
    stream: false,
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`LLM HTTP ${res.status}: ${await res.text()}`);
  }
  const data = await res.json();
  const choice = data.choices?.[0];
  if (!choice) throw new Error('No completion returned');
  const msg: ChatMessage = choice.message;
  msg.content = msg.content ?? '';
  return msg;
}

export function systemMessage(): ChatMessage {
  return { role: 'system', content: SYSTEM };
}
