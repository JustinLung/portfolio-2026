import { env } from '$env/dynamic/private';
import { toCommits, toGithubData, toRepos, type ApiCommit, type ApiRepo } from '../../utils/github';
import type { GithubData } from '../../utils/types';

/** Whose public activity the site shows. */
export const GITHUB_USER = 'JustinLung';

const API = 'https://api.github.com';
/** How many of the most recently pushed repos are asked for commits. */
const COMMIT_REPOS = 3;
const FRESH_MS = 15 * 60 * 1000;

let cached: { data: GithubData; fetchedAt: number } | null = null;

async function request<T>(path: string, fetcher: typeof fetch): Promise<T> {
	const headers: Record<string, string> = {
		accept: 'application/vnd.github+json',
		'x-github-api-version': '2022-11-28'
	};

	// Optional. Without it GitHub allows 60 requests an hour per IP, which shared hosting can use up.
	if (env.GITHUB_TOKEN) headers.authorization = `Bearer ${env.GITHUB_TOKEN}`;

	const response = await fetcher(`${API}${path}`, { headers });
	if (!response.ok) throw new Error(`GitHub ${path} responded ${response.status}`);

	return response.json() as Promise<T>;
}

async function load(fetcher: typeof fetch): Promise<GithubData> {
	const apiRepos = await request<ApiRepo[]>(
		`/users/${GITHUB_USER}/repos?type=owner&sort=pushed&per_page=100`,
		fetcher
	);
	const repos = toRepos(apiRepos, GITHUB_USER);

	// A repo whose commits fail just contributes none.
	const results = await Promise.allSettled(
		repos
			.slice(0, COMMIT_REPOS)
			.map((repo) =>
				request<ApiCommit[]>(`/repos/${GITHUB_USER}/${repo.name}/commits?per_page=5`, fetcher).then(
					(commits) => [repo.name, commits] as const
				)
			)
	);

	const commitsByRepo = Object.fromEntries(
		results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))
	);

	return toGithubData(repos, toCommits(commitsByRepo));
}

/**
 * Public repos and recent commits, kept in memory for 15 minutes per server instance. If GitHub
 * fails or rate-limits, the last good copy is served instead; with none, the error is thrown.
 */
export async function getGithubData(fetcher: typeof fetch): Promise<GithubData> {
	if (cached && Date.now() - cached.fetchedAt < FRESH_MS) return cached.data;

	try {
		cached = { data: await load(fetcher), fetchedAt: Date.now() };
	} catch (cause) {
		if (!cached) throw cause;
		console.error('GitHub refresh failed, serving the last good copy', cause);
	}

	return cached.data;
}
