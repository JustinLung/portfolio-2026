---
title: GitHub activity
status: Implemented, pending manual verification
owner: ''
created: 2026-12-10
updated: 2026-12-10
---

# GitHub activity

## Summary

Show that the work is ongoing: a "What I'm building right now" list on the work page lists the
latest public commits, and the command palette can open any public repo or the latest commit.

## Context

The site is mostly curated, finished case studies. Recent activity adds proof of current work
without editing the CMS. Related: ADR-014, the command palette spec, the cached-page policy
(ADR-009).

## Users and jobs

- **User:** A hiring decision-maker or peer.
- **Situation:** Checking whether the developer is active and what they build.
- **Job:** See recent work, and jump to the code.
- **Success:** Finds a real recent commit in two clicks, from the page or the keyboard.

## Goals

- A short, honest list of recent public commits (repo, message, how long ago) with links.
- Open a repo, or the latest commit, from the command palette.
- Never slow down or break a page when GitHub is slow, down, or rate limited.

## Non-goals

- Private repositories, pull requests, issues, stars, or a contribution graph.
- Anything on the home page (a GitHub idea for the home page is a separate, later feature).
- Showing every repo on the page (the "All repositories" link goes to GitHub).
- Live updates without a reload.

## User journey

1. A visitor browses the work page and, below the project list, sees the latest commits.
2. They open a commit (new tab, GitHub's commit page) or "All repositories".
3. Or they press Cmd/Ctrl+K, type "repo" or a repo name, and press Enter.
4. If GitHub is unavailable the strip and the GitHub palette group are absent and nothing else changes.

## Experience specification

### Content and hierarchy

Eyebrow "On GitHub", heading "What I'm building right now", then up to five rows of
repo name, commit message (first line, at most 90 characters), and relative time ("3 days ago").
One secondary action: an "All repositories" button, styled like the "All works" button. It sits below the project list on `/work`, and does not
respond to the category filter or the list/grid toggle.

### Responsive behavior

Rows look like the work list's list view: a hairline above, the repo name in the main color, the
message and time in muted text, and a fill that rises from the bottom on hover or focus (md and up).
At `md` and up a row is three columns (repo, message, time). Below it, the repo and time share a
line and the message wraps beneath. Long repo names and messages wrap; nothing overflows.

### Interaction

Each row is one link opening in a new tab, with the same hover fill as the work list and a visible
focus outline. `data-uisfx` hover and `open` cues are set; sound off is equivalent. Palette behavior is in
the command palette spec.

### Motion

- **Purpose:** Relate. The list arrives with the rest of the page's content instead of popping in.
- **Trigger:** The section scrolling to within 15% of the bottom of the viewport (once).
- **Behavior:** GSAP, as in the latest-work section: the header rises and fades in, then the rows
  stagger in, then the button, over about a second with a soft ease-out.
- **Interruption:** Plays once; leaving the page reverts it. Data arriving late just means the
  section (and its animation) starts then.
- **Reduced motion:** No animation (the in-app Motion setting is honored); the list simply shows.

### Accessibility

A `section` labelled by its heading. Times use `<time datetime>`. Each link's accessible name is its
visible text plus "(opens in a new tab)". Text uses the shared tokens, so contrast follows the
theme. Palette results are announced like any other command, with a toast for the outcome.

## States

- Loading: nothing is rendered (no placeholder; the list appears below the projects, so nothing above it moves).
- Empty (no commits): nothing is rendered.
- Error (GitHub down, rate limited, offline): nothing is rendered; the last good server copy is
  used when there is one.
- Success: up to five commits, newest first.
- Partial data: a repo whose commits fail contributes none; repos without a language or description
  still list.
- Long or unusual content: messages are cut at 90 characters with an ellipsis; merge commits are
  dropped unless they are all there is.

## Data and content contract

- Source: GitHub REST API. Repos: `GET /users/{GITHUB_USER}/repos?type=owner&sort=pushed&per_page=100`.
  Commits: `GET /repos/{user}/{repo}/commits?per_page=5` for the three most recently pushed repos.
- Mapping lives in `src/utils/github.ts` (`toRepos`, `toCommits`); types `GithubRepo`,
  `GithubCommit`, `GithubData` are in `src/utils/types.ts`.
- Repos listed are public, not forks, not archived, and not the profile repo named after the user.
- `/github.json` returns `{ repos, commits }`, cache `public, max-age=300, s-maxage=900,
stale-while-revalidate=86400`; errors return `502` with `no-store`. The server also keeps a
  15-minute in-memory copy and serves the last good one if a refresh fails.
- Env: `GITHUB_TOKEN` (optional, server-only) raises the limit from 60 to 5,000 requests an hour.
  `GITHUB_USER` is a constant in `src/lib/server/github.ts`.
- Commits are read per repo because the Events API was almost empty for this account and commit
  search misses commits authored with an unlinked email (ADR-014).

## Technical approach

- `src/lib/server/github.ts` fetches, maps, and caches; `src/routes/github.json/+server.ts` serves it.
- `src/lib/github.svelte.ts` fetches `/github.json` once per visit for both consumers.
- `GithubActivity.svelte` renders the list (mounted in `src/routes/work/+page.svelte`); `CommandPalette.svelte` adds the GitHub group.
- `formatRelativeTime` in `src/utils/date.ts` computes "3 days ago" in the browser, so a cached
  page never shows stale times.

## Acceptance criteria

- [x] Given GitHub data, when the work page loads, then up to five commits show as links with repo,
      message, and relative time.
- [x] Given GitHub is unavailable, then the list is absent and the page has no errors.
- [x] The home page has no GitHub list.
- [x] Given the palette, when "open repo" and a repo name are typed, then Enter opens that repo in a
      new tab and a toast confirms it.
- [x] Given the palette, when "latest commit" is chosen, then the newest commit opens in a new tab.
- [x] Given GitHub is unavailable, then the palette works and has no GitHub group.
- [x] Mapping rules (forks, archived, profile repo, merges, message length, ordering) are covered by
      automated tests.
- [ ] Manual keyboard and screen-reader pass, all five themes in light and dark.

## Verification evidence

- Automated: `pnpm check` (0 errors), `pnpm lint`, `pnpm build`, and 10 new Playwright tests
  (`tests/e2e/github.spec.ts`: 5 for the mapping helpers, 6 for the work page list, the absent
  home page list, and the palette with a mocked `/github.json`).
- Real data: `/github.json` was checked against the live API (40 repos, 5 commits, correct headers).
- Not yet done: manual walk-through, VoiceOver/NVDA, and a check on the deployed site.

## Open questions

- [ ] What should GitHub show on the home page, if anything? (Deliberately left for later.)
- [ ] Is three repos enough if activity is spread across more?
