import { createHash } from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';

/** 知らせた記録を残す期間。過ぎたものは起動時に消す */
const RECORD_LIFETIME_MS = 30 * 24 * 60 * 60_000;

/** ほかのウィンドウが記録している間に待つ間隔と回数。読み書きは小さいファイル 1 つなので、すぐ終わる */
const LOCK_RETRY_MS = 20;
const LOCK_RETRIES = 25;
/** 記録の途中でウィンドウが落ちて残ったロックとみなす時間 */
const STALE_LOCK_MS = 5000;

/**
 * 同じ内容を、複数のウィンドウや起動のたびに知らせないための記録。
 * 拡張機能はウィンドウごとに別のプロセスで動くので、共有のフォルダーのファイルで伝え合う。
 * ファイルを読み書きできない時は、知らせ損ねるより重なるほうがよいので、このウィンドウの記録だけで決める
 */
export class NotificationGate {
  private readonly focusFile: string;
  /** 知らせた日時を、内容ごとに 1 ファイルで置く */
  private readonly shownDir: string;
  /** 解決するまで 2 度と知らせない内容を置く。期間が過ぎても消さない */
  private readonly onceDir: string;
  private readonly locksDir: string;
  /** ファイルに書けなかった記録。書けたものはファイルだけを見て、ほかのウィンドウが消したことにも従う */
  private readonly memory = new Map<string, number>();

  constructor(
    dir: string,
    private readonly windowId: string,
    private readonly now: () => number = Date.now
  ) {
    this.focusFile = path.join(dir, 'focused-window');
    this.shownDir = path.join(dir, 'shown');
    this.onceDir = path.join(dir, 'once');
    this.locksDir = path.join(dir, 'locks');
  }

  /** このウィンドウが前面に来た時に呼ぶ */
  async markFocused(): Promise<void> {
    await write(this.focusFile, this.windowId);
  }

  /** 最後に前面にあったウィンドウか。知らせるのはこのウィンドウだけにする */
  async isLastFocused(): Promise<boolean> {
    const id = await read(this.focusFile);
    return id === undefined || id === this.windowId;
  }

  /**
   * since 以降にどのウィンドウも知らせていなければ、知らせたと記録して true を返す。
   * since には、まだ起きていなかったと分かっている日時を渡す
   */
  claim(key: string, since: number): Promise<boolean> {
    return this.record(path.join(this.shownDir, fileName(key)), since);
  }

  /** release を呼ぶまでに 1 度だけ true を返す。ウィンドウを開き直しても覚えている */
  claimOnce(key: string): Promise<boolean> {
    return this.record(path.join(this.onceDir, fileName(key)), 0);
  }

  /** 解決した時に呼ぶ。次に起きた時は、また知らせる */
  async release(key: string): Promise<void> {
    const file = path.join(this.onceDir, fileName(key));
    this.memory.delete(file);
    await fs.rm(file, { force: true }).catch(() => undefined);
  }

  /** 古い記録を消す */
  async cleanUp(): Promise<void> {
    const names = await fs.readdir(this.shownDir).catch(() => []);
    for (const name of names) {
      const file = path.join(this.shownDir, name);
      const at = Number(await read(file));
      if (!(at > this.now() - RECORD_LIFETIME_MS)) {
        await fs.rm(file, { force: true }).catch(() => undefined);
      }
    }
  }

  /** 読んでから書くまでの間に、ほかのウィンドウが同じ内容を記録しないよう、ロックを取って行う */
  private async record(file: string, since: number): Promise<boolean> {
    const lock = path.join(this.locksDir, path.basename(file));
    const locked = await acquireLock(lock);
    try {
      const shownAt = Math.max(Number((await read(file)) ?? -1), this.memory.get(file) ?? -1);
      if (shownAt >= since) {
        return false;
      }
      const at = this.now();
      this.memory.set(file, at);
      if (await write(file, String(at))) {
        this.memory.delete(file);
      }
      return true;
    } finally {
      if (locked) {
        await fs.rm(lock, { force: true }).catch(() => undefined);
      }
    }
  }
}

/** ロックのファイルを作れたら true。作れないまま待つ回数を超えた時は、ロック無しで続ける */
async function acquireLock(lock: string): Promise<boolean> {
  await fs.mkdir(path.dirname(lock), { recursive: true }).catch(() => undefined);
  for (let i = 0; i < LOCK_RETRIES; i++) {
    try {
      await fs.writeFile(lock, '', { flag: 'wx' });
      return true;
    } catch (error) {
      // Windows では、消している途中のファイルを作ろうとすると EPERM になる
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EEXIST' && code !== 'EPERM') {
        return false;
      }
    }
    const stat = await fs.stat(lock).catch(() => undefined);
    if (stat && Date.now() - stat.mtimeMs > STALE_LOCK_MS) {
      await fs.rm(lock, { force: true }).catch(() => undefined);
    } else {
      await new Promise((resolve) => setTimeout(resolve, LOCK_RETRY_MS));
    }
  }
  return false;
}

/** キーには URL やエラーの文が入るので、ファイル名に使える形にする */
function fileName(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

async function read(file: string): Promise<string | undefined> {
  return fs.readFile(file, 'utf8').catch(() => undefined);
}

/** 書けたかを返す。書けなくても、一覧の表示と通知は続ける */
async function write(file: string, content: string): Promise<boolean> {
  try {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content);
    return true;
  } catch {
    return false;
  }
}
