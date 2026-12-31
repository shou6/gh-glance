# Change Log

All notable changes to this extension are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

- The Marketplace name also says "PR": GH Glance - Pull Requests (PR) & Issues for GitHub. The view and commands are still named GH Glance

## [0.4.1]

- The Marketplace description and the README also say "PR", so that the extension is easier to find when searching for "GitHub PR"

## [0.4.0]

- The Marketplace name, description, categories and keywords now say that the extension is for GitHub pull requests and issues. The view and commands are still named GH Glance
- The README starts with what you can see and how to get started, and explains how to use GH Glance with the GitHub Pull Requests extension
- Your pull requests with failed CI or merge conflicts are listed under Needs Your Action, even while they wait for review or are approved. Drafts move there only when they get a review
- With several windows open, a change is notified once, in the window you used last. The other windows no longer repeat it
- The warning that GitHub CLI is missing or not signed in is shown once instead of every time VS Code starts. The sidebar keeps showing what to do, and refreshing by hand shows the warning again

## [0.3.0]

- The details panel has an Artifacts tab for pull requests, showing the Markdown and HTML artifacts for the latest commit. HTML artifacts are shown in isolation with scripts disabled. The tab is hidden on servers without pull request artifacts
- Tables in descriptions and comments have borders, and no longer break in the middle of words

## [0.2.0]

- My Pull Requests are grouped into Needs Your Action (changes requested, or review comments only), Waiting for Review (with the pending reviewers), Approved and No Reviewers. Review status now also works in repositories without required reviews, including the icons, notifications and status bar count
- New lists: Reviewed Pull Requests, Mentioned Pull Requests and Mentioned Issues. New mentions are notified. Ask AI treats reviewed pull requests as a review request
- Assigned lists no longer repeat what you opened yourself
- Issue lists start collapsed
- The details panel has a Files Changed tab for pull requests. With `ghGlance.detailPanel.review` on, you can add comments to lines and send them together as one review (comment, approve or request changes). Pending comments are kept while the panel is open
- Review comments in the details panel show the lines they refer to
- The right column of the details panel stays in view while scrolling when it sits beside the conversation

## [0.1.0]

Initial release.

- Pull requests (review requests, your pull requests, assigned pull requests) and issues (your issues, assigned issues) in two sidebar views, using GitHub CLI
- Lists show only the repositories open in the window by default. Switch to all repositories with the filter button in the sidebar title. Notifications cover all repositories
- Review, CI and merge conflict status for pull requests
- Notifications, status bar counts and view badge
- Search across issues and pull requests
- Open in browser, copy URL and check out pull requests
- Multiple hosts, including GitHub Enterprise Server
- Clicking an item shows its details in an editor tab. Commenting, reviewing, replying to and resolving review comments, editing labels, assignees, reviewers, the title and draft state, merging and closing from the panel can each be turned on in `ghGlance.detailPanel.*` (all off by default)
- Ask AI: hand an issue or pull request to Claude Code, Copilot Chat or Claude, or copy the prompt. The prompt includes the description, unresolved review comments, reviews and failing CI checks. The AI tools to offer are set in `ghGlance.ai.*`
