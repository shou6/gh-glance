# GH Glance

[![CI](https://github.com/shou6/gh-glance/actions/workflows/ci.yml/badge.svg)](https://github.com/shou6/gh-glance/actions/workflows/ci.yml)

[日本語](README.ja.md)

See at a glance the issues and pull requests that need you, with review and CI status, right in the VS Code sidebar. It uses your GitHub CLI (`gh`) sign-in, so it works with github.com and GitHub Enterprise Server without another token.

## Features

- **Five lists** in the **GH Glance** sidebar, newest first:
  - Review Requests (to you, and optionally to your teams)
  - My Pull Requests
  - Assigned Pull Requests
  - My Issues
  - Assigned Issues
- **Status at a glance** for pull requests: draft, approved, changes requested, CI failed or running, and merge conflicts. Icons turn red, orange, yellow or green so you can see what needs action first. Hover for details.
- **Notifications** when a review is requested, something is assigned to you, or CI, approval or change requests change on your pull requests.
- **Status bar and badge** with the number of review requests and of your pull requests that need attention.
- **Search** issues and pull requests across repositories with keywords and GitHub search qualifiers.
- **Actions** on each item: open in browser, copy URL, and check out a pull request with `gh pr checkout`.
- **Multiple hosts**: show github.com and your GitHub Enterprise Server side by side.

## Usage

1. Install [GitHub CLI](https://cli.github.com/) and sign in with `gh auth login`.
2. Open the **GH Glance** view in the Activity Bar.
3. Click an item to open it in the browser. Right-click for more actions.
4. Use the search icon in the view title to search across issues and pull requests.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `ghGlance.hosts` | `["github.com"]` | Hosts to show, as signed in with `gh auth login` |
| `ghGlance.extraQualifiers` | `""` | Search qualifiers added to every list, for example `org:my-company` |
| `ghGlance.includeTeamReviewRequests` | `true` | Include review requests sent to your teams |
| `ghGlance.refreshInterval` | `5` | Minutes between automatic refreshes. `0` turns it off |
| `ghGlance.maxItems` | `30` | Maximum items in each list (1-100) |
| `ghGlance.notifications.enabled` | `true` | Show notifications on changes |
| `ghGlance.statusBar.enabled` | `true` | Show counts in the status bar |
| `ghGlance.ghPath` | `gh` | Path to `gh` when it is not on the PATH that VS Code sees |

## Requirements

- Visual Studio Code 1.140 or later
- [GitHub CLI](https://cli.github.com/), signed in with `gh auth login`

## License

[MIT](LICENSE)
