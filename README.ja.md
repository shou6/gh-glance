# GH Glance

[![CI](https://github.com/shou6/gh-glance/actions/workflows/ci.yml/badge.svg)](https://github.com/shou6/gh-glance/actions/workflows/ci.yml)

[English](README.md)

自分の対応が要る Issue と PR を、レビューと CI の状態つきで VS Code のサイドバーに一覧する。GitHub CLI（`gh`）のサインインをそのまま使うので、別のトークンを用意せずに github.com と GitHub Enterprise Server で使える。

## 機能

- サイドバーの **GH Glance** に、5 つの一覧を更新の新しい順に表示する
  - レビュー依頼（自分宛て。設定でチーム宛ても含める）
  - 自分が作成した PR
  - アサインされた PR
  - 自分が作成した Issue
  - アサインされた Issue
- PR の状態を一目で示す：ドラフト、承認済み、変更の要求あり、CI の失敗・実行中、競合あり。アイコンを赤・橙・黄・緑に塗り分け、先に対応するものが分かるようにする。マウスを載せると詳細を表示する
- レビューを依頼された時、アサインされた時、自分の PR の CI・承認・変更の要求が変わった時に**通知**する
- **ステータスバーとバッジ**に、レビュー依頼の数と、対応が要る自分の PR の数を表示する
- キーワードと GitHub の検索条件で、リポジトリをまたいで Issue と PR を**検索**する
- 各行から、ブラウザーで開く、URL をコピー、`gh pr checkout` で PR をチェックアウト、ができる
- github.com と GitHub Enterprise Server を**並べて表示**できる

## 使い方

1. [GitHub CLI](https://cli.github.com/) を入れ、`gh auth login` でサインインする
2. アクティビティバーの **GH Glance** を開く
3. 行をクリックするとブラウザーで開く。右クリックでほかの操作を選べる
4. ビューの上部の検索アイコンで、Issue と PR をまたいで検索する

## 設定

| 設定 | 既定値 | 説明 |
| --- | --- | --- |
| `ghGlance.hosts` | `["github.com"]` | 表示するホスト。`gh auth login` でサインインしたもの |
| `ghGlance.extraQualifiers` | `""` | すべての一覧に足す検索条件。例：`org:my-company` |
| `ghGlance.includeTeamReviewRequests` | `true` | チームへのレビュー依頼も含める |
| `ghGlance.refreshInterval` | `5` | 自動で更新する間隔（分）。`0` で自動更新しない |
| `ghGlance.maxItems` | `30` | 一覧ごとの最大件数（1〜100） |
| `ghGlance.notifications.enabled` | `true` | 変化を通知する |
| `ghGlance.statusBar.enabled` | `true` | ステータスバーに件数を表示する |
| `ghGlance.ghPath` | `gh` | VS Code から見える PATH に `gh` が無い時の、`gh` のパス |

## 動作環境

- Visual Studio Code 1.140 以上
- [GitHub CLI](https://cli.github.com/)（`gh auth login` でサインイン済み）

## ライセンス

[MIT](LICENSE)
