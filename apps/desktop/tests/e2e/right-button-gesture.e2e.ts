import { test, expect, type ElectronApplication, type Page } from '@playwright/test';
import { launchTestApp, removeTestFixture } from '../helpers/electron-app';
import { mkdir, writeFile } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';

test.describe('right button navigation gesture', () => {
  let fixtureRoot: string;
  let electronApp: ElectronApplication;
  let page: Page;

  test.beforeEach(async () => {
    fixtureRoot = join(tmpdir(), `explore-gesture-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    await createFixture(fixtureRoot);

    electronApp = await launchTestApp(fixtureRoot);
    page = await electronApp.firstWindow();
    await page.waitForLoadState('domcontentloaded');
    await navigateLeftPanelToFixture(page, fixtureRoot);
  });

  test.afterEach(async () => {
    await electronApp?.close();
    await removeTestFixture(fixtureRoot);
  });

  test('right-button horizontal swipes navigate backward and forward', async () => {
    await expect(page.getByText('child-dir', { exact: true })).toBeVisible({ timeout: 15000 });
    await page.getByText('child-dir', { exact: true }).dblclick();
    await expect(page.getByText('inside.txt', { exact: true })).toBeVisible();

    await rightButtonSwipe(page, 'left', -90);

    await expect(page.getByText('child-dir', { exact: true })).toBeVisible();
    await expect(page.getByText('inside.txt', { exact: true })).toHaveCount(0);

    await rightButtonSwipe(page, 'left', 90);

    await expect(page.getByText('inside.txt', { exact: true })).toBeVisible();
    await page.getByText('inside.txt', { exact: true }).click({ button: 'right' });
    await expect(page.getByText('打开文件', { exact: true })).toBeVisible();
  });

  test('right-button swipe still works when contextmenu fires before mouseup', async () => {
    await expect(page.getByText('child-dir', { exact: true })).toBeVisible({ timeout: 15000 });
    await page.getByText('child-dir', { exact: true }).dblclick();
    await expect(page.getByText('inside.txt', { exact: true })).toBeVisible();

    await rightButtonSwipe(page, 'left', -90, { contextMenuBeforeMove: true });

    await expect(page.getByText('child-dir', { exact: true })).toBeVisible();
    await expect(page.getByText('inside.txt', { exact: true })).toHaveCount(0);
  });

  test('plain right click still opens file row context menu', async () => {
    await expect(page.getByText('child-dir', { exact: true })).toBeVisible({ timeout: 15000 });

    await page.getByText('child-dir', { exact: true }).click({ button: 'right' });

    await expect(page.getByText('在另一侧打开', { exact: true })).toBeVisible();
  });

  test('updates selection counts in a fixed footer without covering file rows', async () => {
    const left = page.locator('[data-panel-side="left"]');
    const file = left.getByText('root.txt', { exact: true });
    const folder = left.getByText('child-dir', { exact: true });
    const footer = left.getByTestId('file-list-status');
    const count = footer.getByRole('status');
    const table = left.locator('.file-table');
    await expect(file).toBeVisible({ timeout: 15000 });
    await expect(count).toHaveText(/^共 \d+ 项$/);
    const tableBounds = (await table.boundingBox())!;
    const footerBounds = (await footer.boundingBox())!;
    expect(footerBounds.y).toBeCloseTo(tableBounds.y + tableBounds.height);

    await file.click();
    await expect(count).toHaveText('已选 1 项');
    await folder.click({ modifiers: ['Control'] });
    await expect(count).toHaveText('已选 2 项');
    expect(await table.boundingBox()).toEqual(tableBounds);
    expect(await footer.boundingBox()).toEqual(footerBounds);

    await footer.getByRole('button', { name: '清除选择', exact: true }).press('Enter');
    await expect(count).toHaveText(/^共 \d+ 项$/);
    await folder.dblclick();
    await expect(left.getByText('inside.txt', { exact: true })).toBeVisible();
    await expect(count).toHaveText('共 1 项');
  });
  test('right-button drag renders gesture trail before release', async () => {
    await expect(page.getByText('child-dir', { exact: true })).toBeVisible({ timeout: 15000 });

    const point = await getPanelPoint(page, 'left');
    await page.mouse.move(point.x, point.y);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(point.x - 42, point.y + 2, { steps: 4 });

    await expect(page.getByTestId('mouse-gesture-trail')).toBeVisible();

    await page.mouse.up({ button: 'right' });
  });
  test('mouse back side button navigates back', async () => {
    await enterChildDirectory(page);

    await dispatchMouseButton(page, 'left', 3);

    await expect(page.getByText('child-dir', { exact: true })).toBeVisible();
    await expect(page.getByText('inside.txt', { exact: true })).toHaveCount(0);
  });

  test('horizontal wheel gesture navigates back', async () => {
    await enterChildDirectory(page);

    await wheelOnPanel(page, 'left', -120);

    await expect(page.getByText('child-dir', { exact: true })).toBeVisible();
    await expect(page.getByText('inside.txt', { exact: true })).toHaveCount(0);
  });
});

async function enterChildDirectory(page: Page): Promise<void> {
  await expect(page.getByText('child-dir', { exact: true })).toBeVisible({ timeout: 15000 });
  await page.getByText('child-dir', { exact: true }).dblclick();
  await expect(page.getByText('inside.txt', { exact: true })).toBeVisible();
}

async function getPanelPoint(page: Page, side: 'left' | 'right'): Promise<{ x: number; y: number }> {
  const panel = page.locator(`[data-panel-side="${side}"]`).first();
  const box = await panel.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return { x: 0, y: 0 };
  return {
    x: box.x + box.width * 0.62,
    y: box.y + box.height * 0.48,
  };
}

async function dispatchMouseButton(page: Page, side: 'left' | 'right', button: number): Promise<void> {
  const point = await getPanelPoint(page, side);
  await page.evaluate(
    ({ x, y, button }) => {
      const target = document.elementFromPoint(x, y) ?? document.body;
      target.dispatchEvent(
        new MouseEvent('mouseup', {
          bubbles: true,
          cancelable: true,
          button,
          buttons: 0,
          clientX: x,
          clientY: y,
        }),
      );
    },
    { ...point, button },
  );
}

async function wheelOnPanel(page: Page, side: 'left' | 'right', deltaX: number): Promise<void> {
  const point = await getPanelPoint(page, side);
  await page.mouse.move(point.x, point.y);
  await page.mouse.wheel(deltaX, 0);
}
interface RightButtonSwipeOptions {
  contextMenuBeforeMove?: boolean;
}

async function rightButtonSwipe(
  page: Page,
  side: 'left' | 'right',
  deltaX: number,
  options: RightButtonSwipeOptions = {},
): Promise<void> {
  const panel = page.locator(`[data-panel-side="${side}"]`).first();
  const box = await panel.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;

  const startX = box.x + box.width * 0.62;
  const startY = box.y + box.height * 0.48;
  await page.mouse.move(startX, startY);
  await page.mouse.down({ button: 'right' });
  if (options.contextMenuBeforeMove) {
    await page.evaluate(
      ({ x, y }) => {
        const target = document.elementFromPoint(x, y) ?? document.body;
        target.dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            button: 2,
            buttons: 2,
            clientX: x,
            clientY: y,
          }),
        );
      },
      { x: startX, y: startY },
    );
  }
  await page.mouse.move(startX + deltaX, startY + 2, { steps: 8 });
  await page.mouse.up({ button: 'right' });
}

async function navigateLeftPanelToFixture(page: Page, targetPath: string): Promise<void> {
  await page.getByTestId('edit-path-left').click();
  const pathInput = page.locator('input[spellcheck="false"]').first();
  await expect(pathInput).toBeVisible();
  await pathInput.fill(targetPath);
  await pathInput.press('Enter');
}

async function createFixture(root: string): Promise<void> {
  await mkdir(join(root, 'AppData', 'Roaming'), { recursive: true });
  await mkdir(join(root, 'AppData', 'Local'), { recursive: true });
  await mkdir(join(root, 'child-dir'), { recursive: true });
  await writeFile(join(root, 'root.txt'), 'root', 'utf8');
  await writeFile(join(root, 'child-dir', 'inside.txt'), 'inside', 'utf8');
}
