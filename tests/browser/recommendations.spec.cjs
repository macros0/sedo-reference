const {test, expect} = require('@playwright/test');
const {catalog} = require('./catalog-fixtures.cjs');

const source = 'https://t.me/c/1343697350/49416';

test('recommendation journal links to the message and its editions', async ({page}) => {
 await page.goto('/site/');
 await page.getByRole('link', {name:'Журнал рекомендаций'}).click();
 const journal = page.locator('#recommendation-journal');
 await expect(journal.getByRole('heading', {name:'Журнал рекомендаций'})).toBeVisible();
 const row = journal.getByRole('row').filter({has:page.locator(`a[href="${source}"]`)});
 const sourceLink = container => container.locator(`a[href="${source}"]`);
 await expect(sourceLink(row)).toBeVisible();
 await expect(row).toContainText('otherChildBirth');
 await expect(row).toContainText('<multipart xsi:nil="true"/>');
 await row.getByRole('link', {name:'10110', exact:true}).click();
 await expect(journal).toBeHidden();
 const card = page.locator('#versions');
 const recommendations = card.locator('.message-recommendations');
 const show = recommendations.getByRole('button', {name:/^Показать рекомендации/});
 await expect(show).toBeVisible();
 await expect(show).toHaveAttribute('aria-expanded', 'false');
 await expect(sourceLink(recommendations)).toBeHidden();
 await show.click();
 await expect(sourceLink(recommendations)).toBeVisible();
 await expect(recommendations).toContainText('требует подтверждения');
 await recommendations.getByRole('button', {name:/^Скрыть рекомендации/}).click();
 await expect(show).toHaveAttribute('aria-expanded', 'false');
 await card.getByRole('link', {name:'Открыть дерево'}).first().click();
 const viewer = page.locator('#viewer');
 await viewer.getByRole('button', {name:/^Показать рекомендации/}).click();
 await expect(sourceLink(viewer)).toBeVisible();
 const other = catalog.revisions.find(r => !catalog.recommendations.some(item => item.number===r.number));
 await page.goto('/site/#message='+other.number);
 await expect(page.locator('#versions .message-recommendations')).toHaveCount(0);
});
