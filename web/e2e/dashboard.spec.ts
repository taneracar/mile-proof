import { expect, test } from '@playwright/test';

test('the live campaign loads from Postgres in the browser and keeps updating', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Summer Glow' })).toBeVisible();
  const kpi = page.getByText('Verified impressions').locator('..');
  await expect(kpi.getByText(/^\d{1,3}(,\d{3})+$/)).toBeVisible();
  const first = await kpi.locator('p').nth(1).textContent();
  await expect(page.getByRole('list', { name: 'Vehicles' }).getByRole('listitem')).toHaveCount(8);
  // Live pings keep arriving every few seconds.
  await expect.poll(async () => kpi.locator('p').nth(1).textContent(), { timeout: 20_000 }).not.toBe(first);
  await expect(page.getByText('Checked before counting')).toBeVisible();
});

test('the ended campaign has a frozen case study that can be regenerated', async ({ page }) => {
  await page.goto('/#/case/tidal-launch');
  await expect(page.getByRole('heading', { name: 'Tidal Radio: Launch Week' })).toBeVisible();
  await expect(page.getByText('Version 1')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Verified impressions' })).toBeVisible();
  await page.getByRole('button', { name: 'Generate new version' }).click();
  await expect(page.getByText('Version 2')).toBeVisible();
});

test('ops can move a driver through onboarding', async ({ page }) => {
  await page.goto('/#/drivers');
  const applied = page.getByRole('region', { name: /^Applied/ });
  const approved = page.getByRole('region', { name: /^Approved/ });
  await expect(applied.getByRole('article')).toHaveCount(3);
  const name = (await applied.getByRole('article').first().locator('p').first().textContent())!;
  await applied.getByRole('button', { name: 'Approve' }).first().click();
  await expect(approved.getByText(name)).toBeVisible();
  await expect(applied.getByRole('article')).toHaveCount(2);

  await approved.getByRole('article').filter({ hasText: name }).getByRole('button', { name: 'Book wrap' }).click();
  await approved.getByRole('button', { name: 'Book', exact: true }).click();
  const booked = page.getByRole('region', { name: /^Wrap booked/ });
  await expect(booked.getByText(name)).toBeVisible();

  await booked.getByRole('article').filter({ hasText: name }).getByText(name).click();
  const panel = page.getByRole('dialog', { name: 'Driver details' });
  await expect(panel.getByRole('definition').filter({ hasText: 'Wrap booked' })).toBeVisible();
  await expect(panel.getByRole('listitem').filter({ hasText: 'ops@demo' })).toHaveCount(2);
  await expect(panel.getByText('Your wrap is booked for')).toBeVisible();
});

test('the server refuses a bad applicant and says why, field by field', async ({ page }) => {
  await page.goto('/#/drivers');
  await page.getByRole('button', { name: 'Add applicant' }).click();
  const form = page.getByRole('dialog', { name: 'Add an applicant' });
  await form.getByLabel('Full name').fill('Old Car');
  await form.getByLabel('Email').fill('maya.reyes@example.com'); // already applied in the seed
  await form.getByLabel('Phone').fill('12');
  await form.getByLabel('Make').fill('Ford');
  await form.getByLabel('Model').fill('Focus');
  await form.getByLabel('Year').fill('2005');
  await form.getByRole('button', { name: 'Add applicant' }).click();
  await expect(form.getByText('Use a US phone number')).toBeVisible();
  await expect(form.getByText(/Vehicles from \d{4} or newer/)).toBeVisible();
});

test('analytics events are recorded locally when no PostHog key is set', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Summer Glow' })).toBeVisible();
  await page.getByRole('button', { name: /^Analytics/ }).click();
  const panel = page.getByRole('region', { name: 'Analytics debug' });
  await expect(panel.getByText('campaign_viewed')).toBeVisible();
  await expect(panel.getByText('local only, no key set', { exact: false })).toBeVisible();
});
