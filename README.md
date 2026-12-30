# GH Glance

[![CI](https://github.com/shou6/gh-glance/actions/workflows/ci.yml/badge.svg)](https://github.com/shou6/gh-glance/actions/workflows/ci.yml)

[日本語](README.ja.md)

See the GitHub pull requests and issues that need you, right in the VS Code sidebar: who is waiting for your review, which of your pull requests failed CI, got changes requested or have merge conflicts.

- **Know what to do next**: colored icons, a status bar count and notifications show what changed.
- **Every repository in one place**: list the repositories open in the window, or all of your repositories, without opening them.
- **No extra token**: uses your [GitHub CLI](https://cli.github.com/) (`gh`) sign-in, for github.com and GitHub Enterprise Server.

![Pull requests and issues in the sidebar](images/sidebar.png)

![Details of a pull request in an editor tab](images/detail-panel.png)

## Getting started

1. Install [GitHub CLI](https://cli.github.com/) and sign in with `gh auth login`. GH Glance needs it to read GitHub.
2. Open the **GH Glance** view in the Activity Bar.
3. Click an item to show its details (description, CI checks, unresolved review comments, reviews and comments) in an editor tab. Review comments show the lines they refer to. For pull requests, the Files Changed tab shows the diff and the Artifacts tab shows the [pull request artifacts](https://docs.github.com/en/pull-requests/reference/pull-request-artifacts) for the latest commit (scripts in HTML artifacts do not run). Use the arrow icon to open it in the browser, or right-click for more actions.
4. Use the search icon in the view title to search across issues and pull requests.
5. Click the sparkle icon on an item to ask an AI tool about it.

## Using it with GitHub Pull Requests

The official [GitHub Pull Requests](https://marketplace.visualstudio.com/items?itemName=GitHub.vscode-pull-request-github) extension is for working on a pull request: creating it, checking it out and reviewing it in the editor. GH Glance is for noticing which pull requests and issues need you, and handing them to the browser or an AI tool. You can use GH Glance on its own, or next to the official extension.

## Features

- **Eight lists** in two views of the **GH Glance** sidebar, newest first:
  - **Pull Requests**: Review Requests (to you, and optionally to your teams), My Pull Requests, Assigned Pull Requests, Reviewed Pull Requests (reviewed by you and not requested again), Mentioned Pull Requests
  - **Issues**: My Issues, Assigned Issues, Mentioned Issues. The issue lists start collapsed
  - Assigned and mentioned lists leave out what you opened yourself, and mentioned pull requests leave out review requests
- **My Pull Requests are grouped by what they wait for**: Needs Your Action (CI failed, merge conflicts, changes requested, or review comments only), Waiting for Review (with the pending reviewers), Approved and No Reviewers. This works in repositories without required reviews too.
- **Lists only the repositories open in the window** by default. Use the filter button in the sidebar title to switch to all repositories. When no repository folder is open, all repositories are listed. While one repository is listed, items omit the repository name. Notifications cover all repositories either way.
- **Status at a glance** for pull requests: draft, approved, changes requested, CI failed or running, and merge conflicts. Icons turn red, orange, yellow or green so you can see what needs action first. Hover for details.
- **Notifications** when a review is requested, something is assigned to you, you are mentioned, or CI, approval or change requests change on your pull requests. With several windows open, each change is shown once, in the window you used last.
- **Status bar and badge** with the number of review requests and of your pull requests that need attention.
- **Search** issues and pull requests across repositories with keywords and GitHub search qualifiers.
- **Actions** on each item: open in browser, copy URL, and check out a pull request with `gh pr checkout`.
- **Multiple hosts**: show github.com and your GitHub Enterprise Server side by side.
- **Ask AI**: hand an issue or pull request to an AI tool with a prompt built from its description, unresolved review comments, reviews and failing CI checks. Issues are sent as a fix request, your pull requests as an update request, and review requests and pull requests you reviewed as a review request.
  - **Claude Code**: opens a new conversation in the Claude Code extension with the prompt filled in, or starts the Claude Code CLI in a terminal.
  - **Copilot Chat**: opens Copilot Chat in agent mode (or the mode you set) with the prompt filled in.
  - **Claude**: opens claude.ai or the Claude desktop app with the prompt filled in, and also copies the prompt in case it is not filled in.
  - **Copy Prompt**: copies the prompt to paste into any AI tool.

  Claude Code and Copilot Chat work on the repository open in the window, so GH Glance checks that the folder of the item's repository is open first. The prompt asks the AI not to commit or push until you approve.

## Settings

| Setting                              | Default          | Description                                                                                               |
| ------------------------------------ | ---------------- | --------------------------------------------------------------------------------------------------------- |
| `ghGlance.hosts`                     | `["github.com"]` | Hosts to show, as signed in with `gh auth login`                                                          |
| `ghGlance.extraQualifiers`           | `""`             | Search qualifiers added to every list, for example `org:my-company`                                       |
| `ghGlance.includeTeamReviewRequests` | `true`           | Include review requests sent to your teams                                                                |
| `ghGlance.refreshInterval`           | `5`              | Minutes between automatic refreshes. `0` turns it off                                                     |
| `ghGlance.maxItems`                  | `30`             | Maximum items in each list (1-100)                                                                        |
| `ghGlance.notifications.enabled`     | `true`           | Show notifications on changes                                                                             |
| `ghGlance.statusBar.enabled`         | `true`           | Show counts in the status bar                                                                             |
| `ghGlance.ghPath`                    | `gh`             | Path to `gh` when it is not on the PATH that VS Code sees                                                 |
| `ghGlance.detailPanel.comment`       | `false`          | Allow commenting from the details panel                                                                   |
| `ghGlance.detailPanel.review`        | `false`          | Allow commenting as a review, approving or requesting changes, with line comments, from the details panel |
| `ghGlance.detailPanel.merge`         | `false`          | Allow merging from the details panel                                                                      |
| `ghGlance.detailPanel.closeReopen`   | `false`          | Allow closing and reopening from the details panel                                                        |
| `ghGlance.detailPanel.reviewThreads` | `false`          | Allow replying to and resolving review comments from the details panel                                    |
| `ghGlance.detailPanel.labels`        | `false`          | Allow changing labels from the details panel                                                              |
| `ghGlance.detailPanel.assignees`     | `false`          | Allow changing assignees from the details panel                                                           |
| `ghGlance.detailPanel.reviewers`     | `false`          | Allow changing reviewers from the details panel                                                           |
| `ghGlance.detailPanel.titleAndDraft` | `false`          | Allow editing the title and switching draft from the details panel                                        |
| `ghGlance.ai.agents`                 | all              | AI tools offered by **Ask AI**, in order: `claudeCode`, `copilotChat`, `claudeChat`, `clipboard`          |
| `ghGlance.ai.defaultAgent`           | `ask`            | AI tool that **Ask AI** always uses. `ask` lets you choose each time                                      |
| `ghGlance.ai.includeDetails`         | `true`           | Add the description, review comments, reviews and failing CI checks to the prompt                         |
| `ghGlance.ai.instructions`           | `""`             | Instructions added to every prompt                                                                        |
| `ghGlance.ai.claudeCode.launch`      | `extension`      | Start Claude Code in the `extension` or in a `terminal`                                                   |
| `ghGlance.ai.claudeCode.command`     | `claude`         | Path to the Claude Code CLI for the terminal                                                              |
| `ghGlance.ai.copilotChat.mode`       | `agent`          | Copilot Chat mode to open                                                                                 |
| `ghGlance.ai.claudeChat.target`      | `web`            | Open Claude on the `web` or in the `desktop` app                                                          |

## Requirements

- Visual Studio Code 1.140 or later
- [GitHub CLI](https://cli.github.com/), signed in with `gh auth login`

## License

[MIT](LICENSE)
