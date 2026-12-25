import { isObject, login, num, str } from './parse';

/** PR に添付された Artifact 1 つ（GitHub のプレビュー機能） */
export interface Artifact {
  number: number;
  name: string;
  kind: 'markdown' | 'html';
  /** 最後に更新した人 */
  author: string | undefined;
  /** ISO 8601 */
  updatedAt: string;
  /** 書いたままの Markdown または HTML。HTML は無害化されていない */
  source: string;
  /** Markdown を GitHub が安全な形に整えた HTML */
  bodyHtml?: string;
}

/** Artifact の一覧（REST API）の応答を読む */
export function parseArtifacts(body: string): Artifact[] {
  const json: unknown = JSON.parse(body);
  if (!Array.isArray(json)) {
    throw new Error('The response from GitHub was not a list of artifacts.');
  }
  return json.filter(isObject).map((item) => ({
    number: num(item.number),
    name: str(item.name),
    kind: item.type === 'embedded_html' ? 'html' : 'markdown',
    author: login(item.updated_by_actor) ?? login(item.creator),
    updatedAt: str(item.updated_at) || str(item.created_at),
    source: str(item.body),
  }));
}
