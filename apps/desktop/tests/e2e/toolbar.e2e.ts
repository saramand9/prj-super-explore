import { test, expect, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchTestApp, closeTestApp, removeTestFixture } from '../helpers/electron-app';

test.describe('application command bar', () => {
  let root: string, application: ElectronApplication, page: Page;
  test.beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'explore-toolbar-'));
    const source = join(root, 'Sample project');
    const target = join(root, 'Release');
    await mkdir(source);
    await mkdir(target);
    await writeFile(join(source, 'Roadmap.md'), '# Example roadmap');
    await mkdir(join(root, '.profile/config'), { recursive: true });
    await writeFile(
      join(root, '.profile/config/config.json'),
      JSON.stringify({ indexPaths: [], theme: 'linear' }),
    );
    await writeFile(
      join(root, '.profile/config/spaces.json'),
      JSON.stringify([
        {
          id: 'sample',
          name: '产品设计',
          left: { path: source, tabs: [{ path: source, label: 'Sample project' }], activeTabId: null },
          right: { path: target, tabs: [{ path: target, label: 'Release' }], activeTabId: null },
        },
      ]),
    );
    application = await launchTestApp(root);
    page = await application.firstWindow();
    await expect(page.getByTestId('workspace-menu-trigger')).toBeVisible();
  });
  test.afterEach(async () => {
    if (application) await closeTestApp(application);
    if (root) await removeTestFixture(root);
  });

  test('supports keyboard menus, checked views, Escape and outside dismissal', async () => {
    const menus = page.getByRole('menubar', { name: '主菜单' });
    await menus.getByRole('menuitem', { name: '文件', exact: true }).focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: '打开文件夹', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(menus.getByRole('menuitem', { name: '编辑', exact: true })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await page.keyboard.press('Escape');
    await expect(menus.getByRole('menuitem', { name: '编辑', exact: true })).toBeFocused();
    await menus.getByRole('menuitem', { name: '查看', exact: true }).click();
    const hidden = page.getByRole('menuitemcheckbox', { name: '显示隐藏文件', exact: true });
    await expect(hidden).toHaveAttribute('aria-checked', 'false');
    await hidden.click();
    await menus.getByRole('menuitem', { name: '查看', exact: true }).click();
    await expect(page.getByRole('menuitemcheckbox', { name: '显示隐藏文件', exact: true })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await page.getByTestId('global-toolbar').click({ position: { x: 5, y: 5 } });
    await expect(page.getByRole('menu', { name: '查看' })).toBeHidden();
  });

  test('opens the guide first and supports keyboard navigation between Help tabs', async () => {
    const menus = page.getByRole('menubar');
    const help = menus.getByRole('menuitem', { name: '帮助', exact: true });
    await menus.getByRole('menuitem', { name: '查看', exact: true }).focus();
    await page.keyboard.press('ArrowDown');
    const view = menus.getByRole('menu', { name: '查看', exact: true });
    await expect(view.getByRole('menuitemcheckbox', { name: '显示隐藏文件', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(view).toBeHidden();
    await expect(help).toBeFocused();
    await expect(help).toHaveAttribute('aria-haspopup', 'dialog');
    await page.keyboard.press('Enter');

    const dialog = page.getByRole('dialog', { name: 'Explore 帮助', exact: true });
    const guide = dialog.getByRole('tabpanel', { name: '操作指南', exact: true });
    const guideTab = dialog.getByRole('tab', { name: '操作指南', exact: true });
    await expect(guideTab).toBeFocused();
    await expect(guideTab).toHaveAttribute('aria-selected', 'true');
    const transfer = guide.getByText('在来源一侧选中文件，确认面板底部显示的目标路径。', { exact: true });
    await expect(transfer).toBeVisible();
    await guide.locator('summary').filter({ hasText: '处理路径不可用' }).click();
    await expect(guide.getByText('原目录恢复后，点「重试」重新加载。', { exact: true })).toBeVisible();
    await expect(transfer).toBeHidden();
    await expect(dialog.getByRole('heading', { name: '诊断与日志', exact: true })).toHaveCount(0);

    await guideTab.focus();
    await page.keyboard.press('ArrowRight');
    await expect(dialog.getByRole('tab', { name: '快捷键', exact: true })).toBeFocused();
    const shortcuts = dialog.getByRole('tabpanel', { name: '快捷键', exact: true });
    await expect(shortcuts.getByRole('heading', { name: '浏览与标签', exact: true })).toBeVisible();
    await expect(shortcuts.getByRole('heading', { name: '文件操作', exact: true })).toBeVisible();
    await expect(shortcuts.getByText('Ctrl+C', { exact: true })).toBeVisible();

    await page.keyboard.press('ArrowRight');
    const about = dialog.getByRole('tabpanel', { name: '版本与更新', exact: true });
    const version = await application.evaluate(({ app }) => app.getVersion());
    await expect(about.getByText(`v${version}`, { exact: true })).toBeVisible();
    await expect(about.getByRole('status')).toHaveText('开发模式不检查更新');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(help).toBeFocused();
  });

  test('shows pane transfer buttons without duplicating them in the toolbar', async () => {
    const toolbar = page.getByTestId('global-toolbar');
    const left = page.locator('[data-panel-side="left"]');
    await left.locator('.file-table-name').filter({ hasText: 'Roadmap.md' }).click();
    await expect(toolbar.getByRole('button', { name: /^(复制|移动)到/ })).toHaveCount(0);
    const footer = left.getByTestId('file-list-status');
    await expect(footer.getByRole('button', { name: '复制到右侧', exact: true })).toBeEnabled();
    await expect(footer.getByRole('button', { name: '移动到右侧', exact: true })).toBeEnabled();

    await page.getByRole('menubar').getByRole('menuitem', { name: '编辑', exact: true }).click();
    await page.getByRole('menuitem', { name: '复制到右侧', exact: true }).click();
    await expect
      .poll(() => readFile(join(root, 'Release/Roadmap.md'), 'utf8').catch(() => ''))
      .toBe('# Example roadmap');
    await toolbar.getByRole('button', { name: '新建文件夹', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '新建文件夹', exact: true });
    await dialog.getByRole('textbox', { name: '文件夹名称' }).fill('Design assets');
    await page.keyboard.press('Enter');
    await expect(left.locator('.file-table-name').filter({ hasText: 'Design assets' })).toBeVisible();
  });

  test('aligns controls at narrow widths and presents readable grouped menus', async ({}, info) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const header = page.getByTestId('application-chrome');
    const toolbar = page.getByTestId('global-toolbar');
    await expect(toolbar.getByTitle('打开文件夹 (Ctrl+O)', { exact: true })).toHaveCount(0);
    for (const side of ['left', 'right']) {
      const pane = page.locator(`[data-panel-side="${side}"]`);
      await expect(pane.getByTitle('打开文件夹 (Ctrl+O)', { exact: true })).toBeVisible();
    }
    await page.locator('[data-panel-side="left"] .file-table-name').filter({ hasText: 'Roadmap.md' }).click();
    await header.screenshot({ path: info.outputPath('toolbar_overview.png') });
    await page.getByRole('menubar').getByRole('menuitem', { name: '文件', exact: true }).click();
    await expect(page.getByRole('menu', { name: '文件' })).toBeVisible();
    await page.getByRole('menu', { name: '文件' }).screenshot({ path: info.outputPath('toolbar_menu.png') });
    await page.keyboard.press('Escape');
    await page.getByRole('menubar').getByRole('menuitem', { name: '编辑', exact: true }).click();
    await page
      .getByRole('menu', { name: '编辑' })
      .screenshot({ path: info.outputPath('toolbar_edit_menu.png') });
    await page.keyboard.press('Escape');
    for (const width of [900, 800]) {
      await page.setViewportSize({ width, height: 700 });
      expect(await header.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
      await expect(toolbar.getByRole('button', { name: '新建文件夹', exact: true })).toBeVisible();
    }
    await page.getByTitle('字号', { exact: true }).selectOption('200');
    expect(await header.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  });
});
