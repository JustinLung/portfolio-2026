import { expect, test } from '@playwright/test';
import { formatRelativeTime } from '../../src/utils/date';
import { toCommits, toRepos, type ApiCommit, type ApiRepo } from '../../src/utils/github';

const repo = (overrides: Partial<ApiRepo>): ApiRepo => ({
	name: 'x',
	html_url: 'https://github.com/me/x',
	description: null,
	language: null,
	pushed_at: '2026-12-01T10:00:00Z',
	fork: false,
	archived: false,
	private: false,
	...overrides
});

const commit = (sha: string, message: string, date: string, parents = 1): ApiCommit => ({
	sha,
	html_url: `https://github.com/me/x/commit/${sha}`,
	parents: Array.from({ length: parents }),
	commit: { message, committer: { date } }
});

test.describe('GitHub data helpers', () => {
	test('toRepos keeps public originals, newest push first, without the profile repo', () => {
		const repos = toRepos(
			[
				repo({ name: 'old', pushed_at: '2026-01-01T00:00:00Z' }),
				repo({ name: 'fork', fork: true }),
				repo({ name: 'gone', archived: true }),
				repo({ name: 'secret', private: true }),
				repo({ name: 'Me' }),
				repo({
					name: 'new',
					pushed_at: '2026-12-01T00:00:00Z',
					description: ' Hello ',
					language: 'TypeScript'
				})
			],
			'me'
		);

		expect(repos.map((r) => r.name)).toEqual(['new', 'old']);
		expect(repos[0]).toMatchObject({ description: 'Hello', language: 'TypeScript' });
	});

	test('toCommits merges repos newest first, drops merge commits, trims to one line', () => {
		const commits = toCommits(
			{
				a: [
					commit('1', 'feat: older\n\nlong body', '2026-12-01T10:00:00Z'),
					commit('2', 'Merge pull request #1', '2026-12-03T10:00:00Z', 2)
				],
				b: [commit('3', 'fix: newest', '2026-12-02T10:00:00Z')]
			},
			5
		);

		expect(commits.map((c) => c.sha)).toEqual(['3', '1']);
		expect(commits[1].message).toBe('feat: older');
		expect(commits[0].repo).toBe('b');
	});

	test('toCommits falls back to merge commits when they are all there is', () => {
		const commits = toCommits({
			a: [commit('1', 'Merge pull request #1', '2026-12-03T10:00:00Z', 2)]
		});

		expect(commits).toHaveLength(1);
	});

	test('toCommits shortens very long messages and respects the limit', () => {
		const commits = toCommits(
			{
				a: Array.from({ length: 8 }, (_, i) =>
					commit(String(i), 'x'.repeat(200), `2026-12-0${i + 1}T10:00:00Z`)
				)
			},
			3
		);

		expect(commits).toHaveLength(3);
		expect(commits[0].message.length).toBeLessThanOrEqual(90);
		expect(commits[0].message.endsWith('…')).toBe(true);
	});

	test('formatRelativeTime reads naturally', () => {
		const now = Date.parse('2026-12-10T12:00:00Z');

		expect(formatRelativeTime('2026-12-10T11:59:40Z', now)).toBe('just now');
		expect(formatRelativeTime('2026-12-10T09:00:00Z', now)).toBe('3 hours ago');
		expect(formatRelativeTime('2026-12-09T09:00:00Z', now)).toBe('yesterday');
		expect(formatRelativeTime('2026-11-26T12:00:00Z', now)).toBe('2 weeks ago');
	});
});

const mock = {
	repos: [
		{
			name: 'portfolio-2026',
			url: 'https://github.com/JustinLung/portfolio-2026',
			description: 'My portfolio',
			language: 'TypeScript',
			pushedAt: '2026-12-04T13:02:00Z'
		},
		{
			name: 'powerlifting-tracker',
			url: 'https://github.com/JustinLung/powerlifting-tracker',
			pushedAt: '2026-10-31T10:00:00Z'
		}
	],
	commits: [
		{
			repo: 'portfolio-2026',
			sha: 'abc1234',
			message: 'feat: add GitHub activity',
			url: 'https://github.com/JustinLung/portfolio-2026/commit/abc1234',
			date: '2026-12-04T13:02:00Z'
		},
		{
			repo: 'jiji-taiwanese-fried-chicken',
			sha: 'def5678',
			message: 'fix: menu spacing',
			url: 'https://github.com/JustinLung/jiji-taiwanese-fried-chicken/commit/def5678',
			date: '2026-11-28T10:00:00Z'
		}
	]
};

test.describe('GitHub on the site', () => {
	test('the work page lists recent commits as links', async ({ page }) => {
		await page.route('**/github.json', (route) => route.fulfill({ json: mock }));
		await page.goto('/work');

		const strip = page.getByRole('region', { name: 'What I’m building right now' });
		await expect(strip).toBeVisible();
		await expect(
			strip.getByRole('link', { name: /portfolio-2026.*feat: add GitHub activity/ })
		).toHaveAttribute('href', mock.commits[0].url);
		await expect(strip.locator('time')).toHaveCount(2);
	});

	test('the home page has no commit strip', async ({ page }) => {
		await page.route('**/github.json', (route) => route.fulfill({ json: mock }));
		await page.goto('/');
		await page.waitForLoadState('networkidle');

		await expect(page.getByRole('region', { name: 'What I’m building right now' })).toHaveCount(0);
	});

	test('the strip is absent when GitHub is unavailable', async ({ page }) => {
		await page.route('**/github.json', (route) =>
			route.fulfill({ status: 502, json: { error: 'x' } })
		);
		await page.goto('/work');
		await page.waitForLoadState('networkidle');

		await expect(page.getByRole('region', { name: 'What I’m building right now' })).toHaveCount(0);
	});

	test('the palette opens a repo in a new tab', async ({ page, context }) => {
		await page.route('**/github.json', (route) => route.fulfill({ json: mock }));
		await page.goto('/');
		await page.waitForLoadState('networkidle');
		await page.keyboard.press('ControlOrMeta+k');

		const popup = context.waitForEvent('page');
		await page.getByRole('combobox', { name: 'Search commands' }).fill('open repo powerlifting');
		await page.keyboard.press('Enter');

		expect((await popup).url()).toContain('github.com/JustinLung/powerlifting-tracker');
		await expect(
			page.locator('.toast', { hasText: 'Opened powerlifting-tracker on GitHub' })
		).toBeVisible();
	});

	test('the palette opens the latest commit', async ({ page, context }) => {
		await page.route('**/github.json', (route) => route.fulfill({ json: mock }));
		await page.goto('/');
		await page.waitForLoadState('networkidle');
		await page.keyboard.press('ControlOrMeta+k');

		const popup = context.waitForEvent('page');
		await page.getByRole('combobox', { name: 'Search commands' }).fill('latest commit');
		await page.keyboard.press('Enter');

		expect((await popup).url()).toContain('/commit/abc1234');
	});

	test('the palette still works with no GitHub data', async ({ page }) => {
		await page.route('**/github.json', (route) =>
			route.fulfill({ status: 502, json: { error: 'x' } })
		);
		await page.goto('/');
		await page.waitForLoadState('networkidle');
		await page.keyboard.press('ControlOrMeta+k');
		await page.getByRole('combobox', { name: 'Search commands' }).fill('github');

		await expect(page.getByRole('option', { name: /Open repo/ })).toHaveCount(0);
		await page.getByRole('combobox', { name: 'Search commands' }).fill('work');
		await expect(page.getByRole('option', { name: /Go to Work/ })).toBeVisible();
	});
});
