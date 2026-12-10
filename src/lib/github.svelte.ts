import { resolve } from '$app/paths';
import type { GithubData } from '../utils/types';

/** Shared by the home strip and the command palette so GitHub is asked for once per visit. */
export const githubState = $state<{ data: GithubData | null }>({ data: null });

let pending: Promise<void> | null = null;

/** Fetches `/github.json` once. A failed request is forgotten, so the next caller retries. */
export function loadGithub(): Promise<void> {
	if (githubState.data) return Promise.resolve();

	pending ??= fetch(resolve('/github.json'))
		.then((response) => (response.ok ? (response.json() as Promise<GithubData>) : null))
		.then((data) => {
			if (data) githubState.data = data;
		})
		.catch(() => {
			// The site works without GitHub data; both consumers just show nothing.
		})
		.finally(() => {
			pending = null;
		});

	return pending;
}
