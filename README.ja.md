# GH Glance

[![CI](https://github.com/shou6/gh-glance/actions/workflows/ci.yml/badge.svg)](https://github.com/shou6/gh-glance/actions/workflows/ci.yml)

[English](README.md)

自分の対応が要る GitHub の PR（Pull Request）と Issue を、VS Code のサイドバーで確かめる。レビューを待っている人、CI が失敗した PR、変更を要求された PR、競合している PR が分かる。

- **次にすることが分かる**：アイコンの色、ステータスバーの件数、通知で、変わったことを知らせる
- **複数のリポジトリをまとめて見られる**：ウィンドウで開いているリポジトリだけでなく、開いていないリポジトリも含めたすべてを一覧できる
- **別のトークンが要らない**：[GitHub CLI](https://cli.github.com/)（`gh`）のサインインをそのまま使う。github.com と GitHub Enterprise Server に対応する

![サイドバーの PR と Issue の一覧](images/sidebar.png)

![エディターのタブに開いた PR の詳細](images/detail-panel.png)

## 使い方

1. [GitHub CLI](https://cli.github.com/) を入れ、`gh auth login` でサインインする。GitHub の情報を読むのに必要
2. アクティビティバーの **GH Glance** を開く
3. 行をクリックすると、エディターのタブに詳細（本文、CI のチェック、未解決のレビューコメント、レビュー、コメント）を表示する。レビューの行へのコメントには、対象の行の差分を付ける。PR は「変更されたファイル」のタブで差分を、「Artifacts」のタブで最新のコミットに対する [Artifact](https://docs.github.com/en/pull-requests/reference/pull-request-artifacts) を見られる（HTML の Artifact のスクリプトは動かない）。矢印のアイコンでブラウザーで開き、右クリックでほかの操作を選べる
4. ビューの上部の検索アイコンで、Issue と PR をまたいで検索する
5. 行のきらめきアイコンで、その Issue や PR を AI に頼む

## GitHub Pull Requests との使い分け

公式の [GitHub Pull Requests](https://marketplace.visualstudio.com/items?itemName=GitHub.vscode-pull-request-github) は、PR の作成、チェックアウト、エディターでのレビューなど、PR の作業をするための拡張機能。GH Glance は、自分の対応が要る PR と Issue に気づき、ブラウザーや AI ツールに渡すためのもの。GH Glance だけでも、公式の拡張機能と並べても使える。

## 機能

- サイドバーの **GH Glance** の 2 つのビューに、8 つの一覧を更新の新しい順に表示する
  - **PR**：レビュー依頼（自分宛て。設定でチーム宛ても含める）、自分が作成した PR、アサインされた PR、レビューした PR（再依頼されていないもの）、メンションされた PR
  - **Issue**：自分が作成した Issue、アサインされた Issue、メンションされた Issue。Issue の一覧は折りたたんで表示する
  - アサインとメンションの一覧には、自分が作成したものを出さない。メンションされた PR には、レビュー依頼のものも出さない
- **自分が作成した PR は、何を待っているかで分ける**。分け方は「対応が必要」（CI の失敗、競合、変更の要求、またはコメントだけのレビュー）「レビュー待ち」「承認済み」「レビュアー未設定」の 4 つ。レビュー待ちの PR には依頼先を出す。必須レビューの無いリポジトリでも分けられる
- 一覧には、初期設定ではこのウィンドウで開いているリポジトリのものだけを出す。サイドバーの見出しの絞り込みボタンで、すべてのリポジトリに切り替えられる。リポジトリのフォルダーを開いていない時は、すべてのリポジトリを出す。1 つのリポジトリに絞っている間は、行のリポジトリ名を省く。通知はどちらの時もすべてのリポジトリが対象
- PR の状態を一目で示す：ドラフト、承認済み、変更の要求あり、CI の失敗・実行中、競合あり。アイコンを赤・橙・黄・緑に塗り分け、先に対応するものが分かるようにする。マウスを載せると詳細を表示する
- レビューを依頼された時、アサインされた時、メンションされた時、自分の PR の CI・承認・変更の要求が変わった時に**通知**する。複数のウィンドウを開いていても、同じ変化は最後に使ったウィンドウで 1 度だけ知らせる
- **ステータスバーとバッジ**に、レビュー依頼の数と、対応が要る自分の PR の数を表示する
- キーワードと GitHub の検索条件で、リポジトリをまたいで Issue と PR を**検索**する
- 各行から、ブラウザーで開く、URL をコピー、`gh pr checkout` で PR をチェックアウト、ができる
- github.com と GitHub Enterprise Server を**並べて表示**できる
- Issue や PR を **AI に頼む**。本文、未解決のレビューコメント、レビュー、失敗している CI からプロンプトを作って AI ツールに渡す。Issue は修正、自分の PR は更新、レビュー依頼の PR とレビューした PR はレビューとして頼む
  - **Claude Code**：Claude Code の拡張機能で新しい会話を開き、プロンプトを入れておく。端末で Claude Code の CLI を起動することもできる
  - **Copilot Chat**：Copilot Chat をエージェントモード（または設定したモード）で開き、プロンプトを入れておく
  - **Claude**：claude.ai か Claude のデスクトップアプリを開き、プロンプトを入れておく。入らなかった時のためにコピーもする
  - **プロンプトをコピー**：好きな AI ツールに貼り付けられるようコピーする

  Claude Code と Copilot Chat はウィンドウで開いているリポジトリで作業するので、先にその Issue や PR のリポジトリのフォルダーが開いているかを確かめる。プロンプトでは、承認するまで commit や push をしないよう頼む

## 設定

| 設定                                 | 既定値           | 説明                                                                                                   |
| ------------------------------------ | ---------------- | ------------------------------------------------------------------------------------------------------ |
| `ghGlance.hosts`                     | `["github.com"]` | 表示するホスト。`gh auth login` でサインインしたもの                                                   |
| `ghGlance.extraQualifiers`           | `""`             | すべての一覧に足す検索条件。例：`org:my-company`                                                       |
| `ghGlance.includeTeamReviewRequests` | `true`           | チームへのレビュー依頼も含める                                                                         |
| `ghGlance.refreshInterval`           | `5`              | 自動で更新する間隔（分）。`0` で自動更新しない                                                         |
| `ghGlance.maxItems`                  | `30`             | 一覧ごとの最大件数（1〜100）                                                                           |
| `ghGlance.notifications.enabled`     | `true`           | 変化を通知する                                                                                         |
| `ghGlance.statusBar.enabled`         | `true`           | ステータスバーに件数を表示する                                                                         |
| `ghGlance.ghPath`                    | `gh`             | VS Code から見える PATH に `gh` が無い時の、`gh` のパス                                                |
| `ghGlance.detailPanel.comment`       | `false`          | 詳細パネルからコメントできるようにする                                                                 |
| `ghGlance.detailPanel.review`        | `false`          | 詳細パネルからレビュー（レビューとしてのコメント・承認・変更の要求、行へのコメント）をできるようにする |
| `ghGlance.detailPanel.merge`         | `false`          | 詳細パネルからマージできるようにする                                                                   |
| `ghGlance.detailPanel.closeReopen`   | `false`          | 詳細パネルから閉じる・開き直すをできるようにする                                                       |
| `ghGlance.detailPanel.reviewThreads` | `false`          | 詳細パネルからレビューコメントに返信・解決できるようにする                                             |
| `ghGlance.detailPanel.labels`        | `false`          | 詳細パネルからラベルを変えられるようにする                                                             |
| `ghGlance.detailPanel.assignees`     | `false`          | 詳細パネルから担当者を変えられるようにする                                                             |
| `ghGlance.detailPanel.reviewers`     | `false`          | 詳細パネルからレビュアーを変えられるようにする                                                         |
| `ghGlance.detailPanel.titleAndDraft` | `false`          | 詳細パネルからタイトルとドラフトを変えられるようにする                                                 |
| `ghGlance.ai.agents`                 | すべて           | **AI に頼む** で選べる AI ツールと順番：`claudeCode`、`copilotChat`、`claudeChat`、`clipboard`         |
| `ghGlance.ai.defaultAgent`           | `ask`            | **AI に頼む** でいつも使う AI ツール。`ask` の時は毎回選ぶ                                             |
| `ghGlance.ai.includeDetails`         | `true`           | 本文、レビューコメント、レビュー、失敗している CI をプロンプトに入れる                                 |
| `ghGlance.ai.instructions`           | `""`             | すべてのプロンプトに足す指示                                                                           |
| `ghGlance.ai.claudeCode.launch`      | `extension`      | Claude Code を拡張機能（`extension`）と端末（`terminal`）のどちらで開くか                              |
| `ghGlance.ai.claudeCode.command`     | `claude`         | 端末で使う Claude Code の CLI のパス                                                                   |
| `ghGlance.ai.copilotChat.mode`       | `agent`          | 開く Copilot Chat のモード                                                                             |
| `ghGlance.ai.claudeChat.target`      | `web`            | Claude を Web（`web`）とデスクトップアプリ（`desktop`）のどちらで開くか                                |

## 動作環境

- Visual Studio Code 1.140 以上
- [GitHub CLI](https://cli.github.com/)（`gh auth login` でサインイン済み）

## ライセンス

[MIT](LICENSE)
