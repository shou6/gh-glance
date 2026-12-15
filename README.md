# repo-template-vscode-extensions

VS Code 拡張機能を作る時のテンプレート。clone して初期化し、新しい履歴で拡張機能のリポジトリを作る。
[ai-extension-recommender](https://github.com/shou6/ai-extension-recommender) の開発基盤から、機能に依存しない部分を取り出した。

## 使い方

このリポジトリの手元の clone で、次を実行する。

```bash
npm run create -- <name> ["<Display Name>"] [--declarative]
```

- 作る場所は、テンプレートと同じ親フォルダにある `vscode-extensions/<name>`。GitHub への private のリポジトリの作成と push までを行う
- 表示名を省くと、名前から作る（`table-helper` → `Table Helper`）
- 最初に、同名のフォルダと GitHub のリポジトリが無いことを確かめる。あれば何も作らずに止まる
- clone するのは GitHub 上のテンプレート。テンプレートを直した時は push してから使う
- 途中で失敗した時は、作りかけのフォルダを消してからやり直す

`npm run create` が行うのは、次の手順と同じ内容である。

```bash
git clone --depth 1 https://github.com/shou6/repo-template-vscode-extensions.git <name>
cd <name>
rm -rf .git
npm install
npm run init -- <name> "<Display Name>"
npm install
npm test
git init -b main
git add -A
git commit -m "Initial commit"
gh repo create shou6/<name> --private --source . --push
```

`<name>` は拡張機能の ID になる。小文字・数字・ハイフンだけで書く（例：`table-helper`）。
実行時のコードを持たず、`contributes` だけで完結する拡張機能なら、`npm run init` に `--declarative` を付ける。

GitHub の「Use this template」や `gh repo create --template` は使わない。
これらはテンプレートの全ファイルを最初のコミットに入れるので、公開しないファイル（`CLAUDE.md` など）が履歴に残る。
公開の前に消すには、履歴の書き換えとリポジトリの作り直しが要る（force push では、古いコミットと Actions の実行履歴が消えない）。
`npm run init` は `.git` があると止まる。テンプレートの履歴を引き継がないためである。

`npm run init` は次のことを行う。2 回目の `npm install` は、`package-lock.json` の名前と依存を合わせるため。

- 仮の名前を置き換える
  - `my-extension` → `<name>`
  - `My Extension` → `<Display Name>`
  - `myExtension`（コマンドの接頭辞）→ `<name>` の camelCase
- この README を、`.template/` にある拡張機能用の README（英語と日本語）に入れ替える
- 公開しないファイル（`CLAUDE.md`、`.claude/`、`.automation/`、`docs/`）を `.gitignore` に足す。手元のファイルは残る
- 初期化にだけ使うファイル（`scripts/init.js` とそのテスト、`npm run init`、テンプレート自身の CI）を消す
- `--declarative` を付けた時は、さらに次を行う
  - 実行時のコードとサンプル（`src/extension.ts`、`src/hello.ts` とそのテスト）、`esbuild.js`、`l10n/` と翻訳抽出のテストを消す
  - `package.json` から `main`、`l10n`、コマンド、バンドル用の scripts、`esbuild` と `npm-run-all` を外す
  - F5 の設定からビルドの手順を外す。統合テストは、コマンドを前提にしない形へ差し替える

初期化の後に、次を手で直す。

- [ ] `README.md` と `README.ja.md` に拡張機能の説明を書く
- [ ] `package.json` の `description`（`package.nls.json` と `package.nls.ja.json`）、`categories`、`keywords`
- [ ] `CLAUDE.md` の冒頭に拡張機能の説明を書く（`--declarative` の時は、esbuild、`src/extension.ts`、l10n の記述も消す）
- [ ] `.claude/rules/commit-message.md` の scope 一覧をプロジェクトに合わせる
- [ ] `LICENSE` の年と名義を確認する
- [ ] サンプルの Hello World（`src/hello.ts`、`src/test/unit/hello.test.ts`、`package.json` のコマンド、翻訳）を本来の機能に置き換える。`--declarative` の時は不要
- [ ] 公開前に `resources/icon.png` を差し替える（今は仮のアイコン）

## 含まれるもの

### 拡張機能の開発基盤

| ファイル | 役割 |
| --- | --- |
| `package.json` | scripts、devDependencies、公開パッケージの許可リスト（`files`） |
| `esbuild.js` | `src/extension.ts` を `dist/extension.js` にバンドルする |
| `tsconfig.json` / `eslint.config.mjs` | 型検査（`strict`）と lint |
| `.mocharc.json` / `.vscode-test.mjs` | 単体テスト（Node 上）と統合テスト（VS Code 上）の設定 |
| `.vscode/launch.json` / `tasks.json` | F5 で Extension Development Host を起動する |
| `src/extension.ts` / `src/hello.ts` | サンプルの Hello World コマンド |
| `l10n/` / `package.nls*.json` | 英語と日本語の画面の文字列 |
| `scripts/test-integration-local.js` | `npm run test:integration:local`：`extensionDependencies` を一時ディレクトリに入れてから統合テストを動かす（Windows の EPERM 対策） |
| `scripts/try-extension.js` | `npm run try`：単体テスト → VSIX 生成 → 中身の検査 → 手元の VS Code へ入れ直し |
| `scripts/check-deps.js` | `npm run check:deps`：dependabot の取り込み後に、install → compile → 単体・統合テスト → audit → outdated を通しで動かし、成否をまとめる |
| `scripts/verify-package.js` | `npm run verify:package`：VSIX に入るファイルを許可リストで検査する |
| `scripts/generate-icon.js` | `npm run icon`：仮アイコンを生成する |
| `.github/workflows/ci.yml` | lint、単体テスト、VSIX 生成、3 OS での統合テスト |
| `.github/workflows/release.yml` | タグの push で VSIX を GitHub Release に添付する |
| `.github/workflows/template.yml` | テンプレート自身の CI。通常と `--declarative` の両方で初期化し、ビルド、テスト、パッケージまで通す。初期化で消える |
| `.github/dependabot.yml` | devDependencies と GitHub Actions の新版を月に 1 回確認する（`@types/vscode` は除く） |
| `.template/` | 拡張機能用の README（CI のバッジ付き）と、`--declarative` で差し替えるファイル。初期化で消える |
| `docs/publishing.md` | Marketplace への公開の手順 |

テストで検査していること。

- 翻訳の抜けと、使われなくなった訳（`l10n.test.ts`）
- 公開パッケージの許可リスト、アイコン、CHANGELOG、バージョンの形式、README の CI のバッジ、Dependabot の設定（`packaging.test.ts`）
- VSIX の中身の判定。`main` と `l10n` の有無で、入ってよいファイルが変わる（`verifyPackage.test.ts`）
- 初期化の結果。仮の名前が残らないこと、公開しないファイルを管理外にすること、`--declarative` で外したものを参照するファイルが残らないこと（`initTemplate.test.ts`）
- 統合テストの VS Code が macOS の CI でも起動できること（`userDataDir.test.ts`）
- `package.json` に書いたコマンドがすべて登録されていること（統合テスト）

### 共通の設定

| ファイル | 役割 |
| --- | --- |
| `.editorconfig` | 文字コード UTF-8、改行 LF、インデント 2 スペース |
| `.gitattributes` | 改行コードを LF に統一。`.bat` と `.ps1` は CRLF |
| `.gitignore` | `.env`、`node_modules`、ビルド成果物、`.vsix`、OS のごみファイル。初期化で公開しないファイルが足される |
| `.prettierrc` | Prettier の設定 |
| `.textlintrc` | 日本語文書の校正ルール（ja-technical-writing、jtf-style） |
| `.markdownlint-cli2.jsonc` | Markdown の lint 設定 |
| `CLAUDE.md` | Claude Code 向けの開発ルール |
| `.claude/settings.json` | Claude Code の権限と textlint MCP の有効化 |
| `.claude/rules/commit-message.md` | コミットメッセージ規約 |
| `.claude/.gitignore` | Claude Code のローカルファイルを除外 |
| `.automation/` | 自発提案スキルの状態ファイル（まだ手作業リスト、提案ログ） |
| `LICENSE` | MIT |

## 前提

- Node.js 24、VS Code 1.140 以上
- textlint と markdownlint は Claude Code のユーザー共通 hook（`~/.claude/scripts/`）が実行する。このリポジトリには hook 本体を含めない
