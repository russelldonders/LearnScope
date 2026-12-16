import { expect, test } from './helpers/isolatedLearner';

test('profile edits are saved and shown again after a reload', async ({ page, learner }) => {
  await page.goto('/profile');
  const firstName = page.getByLabel('First name');
  await expect(firstName).toHaveValue(learner.firstName);
  await expect(page.getByLabel('Email')).toHaveValue(learner.email);

  await firstName.fill('Edited');
  await page.getByLabel('Last name').fill(`Learner ${learner.runId} edited`);
  await page.getByLabel('Location').fill('Leeds');
  await page.getByRole('combobox', { name: 'Language' }).selectOption('French');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Profile saved.')).toBeVisible();

  await page.reload();
  await expect(page.getByLabel('First name')).toHaveValue('Edited');
  await expect(page.getByLabel('Last name')).toHaveValue(`Learner ${learner.runId} edited`);
  await expect(page.getByLabel('Location')).toHaveValue('Leeds');
  await expect(page.getByRole('combobox', { name: 'Language' })).toHaveValue('French');
});

test('a blank name is refused and nothing is saved', async ({ page, learner, admin }) => {
  await page.goto('/profile');
  await expect(page.getByLabel('First name')).toHaveValue(learner.firstName);

  // Spaces pass the browser's own required check; the page's own check refuses them.
  await page.getByLabel('First name').fill('   ');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('alert')).toHaveText('Please enter your first and last name.');
  await expect(page.getByText('Profile saved.')).toHaveCount(0);

  const { data } = await admin.from('profiles').select('first_name').eq('id', learner.id).single();
  expect(data?.first_name).toBe(learner.firstName);
});
