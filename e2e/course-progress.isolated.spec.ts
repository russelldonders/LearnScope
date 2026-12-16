import { expect, test } from './helpers/isolatedLearner';

test('completing every item records progress and completes the course', async ({ page, learner, admin, seedCourse }) => {
  const course = await seedCourse(['E2E first link', 'E2E second link']);
  await page.goto(`/courses/${course.courseId}/learn`);

  await expect(page.getByRole('heading', { name: course.name, level: 1 })).toBeVisible();
  await expect(page.getByText('0 / 2 complete')).toBeVisible();
  await expect(page.getByText('Complete every item to finish')).toBeVisible();

  await page.getByRole('button', { name: 'Mark complete & continue' }).click();
  await expect(page.getByText('1 / 2 complete')).toBeVisible();

  // Progress is stored, not just shown: it is still there after a reload.
  await page.reload();
  await expect(page.getByText('1 / 2 complete')).toBeVisible();

  await page.getByRole('button', { name: 'E2E second link' }).first().click();
  await page.getByRole('button', { name: 'Mark complete', exact: true }).click();
  await expect(page.getByText('2 / 2 complete')).toBeVisible();
  await expect(page.getByText('All content complete.')).toBeVisible();
  await expect(page.getByText('Course complete', { exact: true })).toBeVisible();

  const { data: progress } = await admin
    .from('course_content_progress')
    .select('content_item_id, status')
    .eq('user_id', learner.id);
  expect(progress).toHaveLength(2);
  expect(progress?.every((row) => row.status === 'completed')).toBe(true);

  const { data: enrolment } = await admin.from('courses').select('completed_date').eq('id', course.courseId).single();
  expect(enrolment?.completed_date).toBeTruthy();
});
