import type { GithubCommit, GithubData, GithubRepo } from './types';

/** The parts of GitHub's REST responses that are read; everything else is ignored. */
export type ApiRepo = {
	name: string;
	html_url: string;
	description: string | null;
	language: string | null;
	pushed_at: string | null;
	fork: boolean;
	archived: boolean;
	private: boolean;
};

export type ApiCommit = {
	sha: string;
	html_url: string;
	parents?: unknown[];
	commit: {
		message: string;
		committer?: { date?: string } | null;
		author?: { date?: string } | null;
	};
};

const MAX_MESSAGE = 90;

const firstLine = (message: string) => {
	const line = message.split('\n')[0].trim();

	return line.length > MAX_MESSAGE ? `${line.slice(0, MAX_MESSAGE - 1).trimEnd()}…` : line;
};

/**
 * The repos worth listing: public, not forks or archived, and not the profile README repo (named
 * after the user). Newest push first.
 */
export function toRepos(apiRepos: ApiRepo[], user: string): GithubRepo[] {
	return apiRepos
		.filter(
			(repo) =>
				!repo.fork &&
				!repo.archived &&
				!repo.private &&
				repo.pushed_at &&
				repo.name.toLowerCase() !== user.toLowerCase()
		)
		.map<GithubRepo>((repo) => ({
			name: repo.name,
			url: repo.html_url,
			description: repo.description?.trim() || undefined,
			language: repo.language ?? undefined,
			pushedAt: repo.pushed_at!
		}))
		.sort((a, b) => Date.parse(b.pushedAt) - Date.parse(a.pushedAt));
}

/**
 * The newest commits across repos. Merge commits are dropped because "Merge pull request #21" says
 * nothing about what changed, unless that would leave nothing to show.
 */
export function toCommits(commitsByRepo: Record<string, ApiCommit[]>, limit = 5): GithubCommit[] {
	const all = Object.entries(commitsByRepo).flatMap(([repo, commits]) =>
		commits.flatMap<GithubCommit & { merge: boolean }>((item) => {
			const date = item.commit.committer?.date ?? item.commit.author?.date;
			const message = firstLine(item.commit.message);

			return date && message
				? [
						{
							repo,
							sha: item.sha,
							message,
							url: item.html_url,
							date,
							merge: (item.parents?.length ?? 0) > 1
						}
					]
				: [];
		})
	);

	const real = all.filter((commit) => !commit.merge);

	return (real.length > 0 ? real : all)
		.sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
		.slice(0, limit)
		.map(({ repo, sha, message, url, date }) => ({ repo, sha, message, url, date }));
}

export const toGithubData = (repos: GithubRepo[], commits: GithubCommit[]): GithubData => ({
	repos,
	commits
});
