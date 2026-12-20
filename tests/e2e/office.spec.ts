import { expect, test, type Locator, type Page } from '@playwright/test';

async function openOffice(page: Page): Promise<Locator> {
	await page.goto('/about');

	const office = page.locator('#office');

	await office.scrollIntoViewIfNeeded();
	// The controls appear once Three.js has loaded and the scene is running.
	await expect(office.getByRole('button', { name: 'Floor lamp' })).toBeVisible();

	return office;
}

test('the office is a fixed scene: no editing controls', async ({ page }) => {
	const office = await openOffice(page);

	await expect(office.locator('canvas')).toHaveCount(1);
	await expect(office.getByRole('button')).toHaveCount(6);
	await expect(office.getByRole('group')).toHaveCount(0);
});

test('the floor lamp can be switched off and on', async ({ page }) => {
	const office = await openOffice(page);
	const lamp = office.getByRole('button', { name: 'Floor lamp' });

	await expect(lamp).toHaveAttribute('aria-pressed', 'true');
	await lamp.click();
	await expect(lamp).toHaveAttribute('aria-pressed', 'false');
	await expect(office.getByRole('status')).toContainText('Floor lamp off');
});

test('the TV can be switched on and off', async ({ page }) => {
	const office = await openOffice(page);
	const tv = office.getByRole('button', { name: 'TV', exact: true });

	await expect(tv).toHaveAttribute('aria-pressed', 'false');
	await tv.click();
	await expect(tv).toHaveAttribute('aria-pressed', 'true');
	await expect(office.getByRole('status')).toContainText('Attack on Titan');
	await tv.click();
	await expect(office.getByRole('status')).toContainText('TV off');
});

test("the window follows the visitor's clock, and the sky can be cycled", async ({ page }) => {
	await page.clock.install({ time: new Date('2026-12-20T23:30:00') });

	const office = await openOffice(page);
	const sky = office.getByRole('button', { name: /^Sky:/ });

	await expect(sky).toContainText('moonlight');
	await sky.click();
	await expect(sky).toContainText('daylight');
	await sky.click();
	await expect(sky).toContainText('noon');
});

test('the console can be switched on, and everything can be opened and closed', async ({
	page
}) => {
	const office = await openOffice(page);
	const consoleButton = office.getByRole('button', { name: 'Console', exact: true });

	await consoleButton.click();
	await expect(consoleButton).toHaveAttribute('aria-pressed', 'true');
	await expect(office.getByRole('status')).toContainText('monitors');

	await office.getByRole('button', { name: 'Open everything' }).click();
	await expect(office.getByRole('status')).toContainText('Everything opened');
	await office.getByRole('button', { name: 'Close everything' }).click();
	await expect(office.getByRole('status')).toContainText('Everything closed');
});

test('the view can be reset', async ({ page }) => {
	const office = await openOffice(page);

	await office.getByRole('button', { name: 'Reset view' }).click();
	await expect(office.getByRole('status')).toContainText('View reset');
});

test('with 3D quality off there is no canvas, only a description', async ({ page }) => {
	await page.addInitScript(() =>
		localStorage.setItem('portfolio:settings', JSON.stringify({ quality: 'off' }))
	);
	await page.goto('/about');

	const office = page.locator('#office');

	await office.scrollIntoViewIfNeeded();
	await expect(office.getByText('A small 3D model of the office')).toBeVisible();
	await expect(office.locator('canvas')).toHaveCount(0);
	await expect(office.getByRole('button')).toHaveCount(0);
});
