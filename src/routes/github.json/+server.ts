import { getGithubData } from '$lib/server/github';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/**
 * Public repos and latest commits for the home page strip and the command palette. Kept separate
 * from the search index so a GitHub outage can't affect CMS content, and cached longer.
 */
export const GET: RequestHandler = async ({ fetch }) => {
	try {
		const data = await getGithubData(fetch);

		return json(data, {
			headers: {
				'cache-control': 'public, max-age=300, s-maxage=900, stale-while-revalidate=86400'
			}
		});
	} catch (cause) {
		console.error('GitHub data unavailable', cause);

		return json(
			{ error: 'GitHub is unavailable' },
			{ status: 502, headers: { 'cache-control': 'no-store' } }
		);
	}
};
