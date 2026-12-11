import { test, expect, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtemp, mkdir, writeFile, readFile, rename, rmdir, stat, unlink } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { launchTestApp, closeTestApp, removeTestFixture } from '../helpers/electron-app';

test.describe('product usability', () => {
  let root: string;
  let application: ElectronApplication;
  let page: Page;
  let source: string;
  let target: string;

  test.beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'explore-product-ux-'));
    source = join(root, '项目文件');
    target = join(root, '发布目录');
    await mkdir(source);
    await mkdir(target);
    await writeFile(join(source, 'README.md'), '# 产品体验优化\n\n保留目录和搜索结果，在另一栏预览文件。\n');
    await writeFile(join(source, 'package.json'), '{"name":"product-ux-fixture"}');
    await writeFile(join(source, 'copy-check.txt'), 'file transfer fixture');
    await writeFile(join(source, 'search-check.txt'), 'first line\nproduct-ux-needle\nlast line');
    for (const modifier of ['default', 'ctrl', 'shift']) {
      await writeFile(join(source, `drag-${modifier}.txt`), modifier);
    }
    application = await launchTestApp(root);
    page = await application.firstWindow();
    await navigate('left', source);
    await expect(
      page.locator('[data-panel-side="left"] .file-table-name').filter({ hasText: 'README.md' }),
    ).toBeVisible();
  });

  test.afterEach(async () => {
    if (application) await closeTestApp(application);
    if (root) await removeTestFixture(root);
  });

  async function openFolderTab(side: 'left' | 'right', path: string) {
    await application.evaluate(({ ipcMain }, folder) => {
      ipcMain.removeHandler('dialog:openFolder');
      ipcMain.handle('dialog:openFolder', () => folder);
    }, path);
    await page
      .locator(`[data-panel-side="${side}"]`)
      .getByTitle('打开文件夹 (Ctrl+O)', { exact: true })
      .click();
    await expect(page.getByTestId(`edit-path-${side}`)).toBeVisible();
  }

  async function navigate(side: 'left' | 'right', path: string) {
    if ((await page.getByTestId(`edit-path-${side}`).count()) === 0) {
      await openFolderTab(side, path);
      return;
    }
    await page.getByTestId(`edit-path-${side}`).click();
    const input = page.locator('[data-panel-side="' + side + '"] input[spellcheck="false"]');
    await input.fill(path);
    await input.press('Enter');
  }

  test('keeps the directory tree and left pane in sync across navigation and folder changes', async () => {
    const project = join(root, '目录树项目');
    const detail = join(project, '文档', '说明');
    const assets = join(project, '资源');
    await mkdir(detail, { recursive: true });
    await mkdir(assets);
    await writeFile(join(project, 'project.txt'), 'project root');
    await writeFile(join(detail, 'detail.txt'), 'details');
    await writeFile(join(target, 'destination.txt'), 'other pane');
    await openFolderTab('left', project);
    await navigate('right', target);

    const left = page.locator('[data-panel-side="left"]');
    const right = page.locator('[data-panel-side="right"]');
    const toggle = page.getByRole('button', { name: '左栏目录树', exact: true });
    const tree = page.locator('#left-directory-tree');
    const node = (name: string) => tree.getByRole('button', { name, exact: true });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await expect(node('目录树项目')).toHaveAttribute('aria-current', 'location');
    await node('展开 文档').click();
    await expect(node('说明')).toBeVisible();
    await expect(left.getByText('project.txt', { exact: true })).toBeVisible();

    await node('说明').click();
    await expect(left.getByText('detail.txt', { exact: true })).toBeVisible();
    await expect(node('说明')).toHaveAttribute('aria-current', 'location');
    await expect(right.getByText('destination.txt', { exact: true })).toBeVisible();

    await navigate('left', assets);
    await expect(node('资源')).toHaveAttribute('aria-current', 'location');
    const created = join(assets, '新增文件夹');
    await mkdir(created);
    await expect(node('新增文件夹')).toBeVisible();
    await expect(left.getByText('新增文件夹', { exact: true })).toBeVisible();
    await rename(created, join(assets, '整理后'));
    await expect(node('新增文件夹')).toHaveCount(0);
    await expect(node('整理后')).toBeVisible();
    await left.getByText('整理后', { exact: true }).dblclick();
    await expect(node('整理后')).toHaveAttribute('aria-current', 'location');

    await openFolderTab('left', target);
    await expect(node('发布目录')).toHaveAttribute('aria-current', 'location');
    await expect(node('目录树项目')).toHaveCount(0);
    await page.keyboard.press('Control+p');
    const tabs = left.getByPlaceholder('搜索标签页...');
    await tabs.fill('目录树项目');
    await tabs.press('Enter');
    await expect(node('整理后')).toHaveAttribute('aria-current', 'location');
    await expect(node('资源')).toBeVisible();

    await page.setViewportSize({ width: 800, height: 600 });
    await page.getByTitle('字号', { exact: true }).selectOption('200');
    expect(await tree.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await toggle.click();
    await expect(tree).toHaveCount(0);
  });

  test('shows removed directories in the pane without logging IPC exceptions and recovers on retry', async () => {
    const branch = join(source, '待清理');
    const child = join(branch, '当前目录');
    await mkdir(child, { recursive: true });
    await openFolderTab('left', branch);
    await navigate('left', child);
    const left = page.locator('[data-panel-side="left"]');
    const tree = page.locator('#left-directory-tree');
    const node = (name: string) => tree.getByRole('button', { name, exact: true });
    await page.getByRole('button', { name: '左栏目录树', exact: true }).click();
    await expect(node('当前目录')).toHaveAttribute('aria-current', 'location');

    let stderr = '';
    const capture = (chunk: Buffer) => {
      stderr += chunk.toString();
    };
    const output = application.process().stderr;
    if (!output) throw new Error('Electron stderr is unavailable');
    output.on('data', capture);
    try {
      await rmdir(child);
      await rmdir(branch);
      const notice = left.getByTestId('directory-error');
      await expect(notice.getByRole('alert')).toHaveText('路径不可用');
      await expect(node('当前目录')).toHaveCount(0);
      await expect(tree.getByRole('status')).toHaveText('目录暂时无法读取');
      for (const channel of ['file:readDir', 'file:watch'] as const) {
        const rejected = await page.evaluate(
          async ({ path, channel }) => {
            try {
              await window.explore.requests[channel]({ path });
              return '';
            } catch (error) {
              return String(error);
            }
          },
          { path: child, channel },
        );
        const encoded = rejected.split('__EXPLORE_IPC_ERROR__b64:')[1];
        expect(encoded).toBeTruthy();
        expect(JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'))).toMatchObject({
          code: 'FILE_NOT_FOUND',
          channel,
        });
      }

      await mkdir(child, { recursive: true });
      await notice.getByRole('button', { name: '重试', exact: true }).click();
      await expect(notice).toBeHidden();
      await expect(node('当前目录')).toHaveAttribute('aria-current', 'location');
      await mkdir(join(child, '恢复后的目录'));
      await expect(node('恢复后的目录')).toBeVisible();
      await expect(left.getByText('恢复后的目录', { exact: true })).toBeVisible();
      expect(stderr).not.toContain("Error occurred in handler for 'file:readDir'");
      expect(stderr).not.toContain("Error occurred in handler for 'file:watch'");
      expect(stderr).not.toContain('[watcher] failed for');
    } finally {
      output.off('data', capture);
    }
  });

  test('moves the highlighted underline between pinned tabs as the selection changes', async () => {
    const left = page.locator('[data-panel-side="left"]');
    const tab = (name: string) =>
      left.locator('[data-explorer-tab-active]').filter({ hasText: new RegExp(`^${name}$`) });
    for (const name of ['trees', 'graphs']) {
      const path = join(source, name);
      await mkdir(path);
      await openFolderTab('left', path);
      await tab(name).click({ button: 'right' });
      await left.getByRole('button', { name: '固定标签', exact: true }).click();
      await expect(tab(name).locator('.lucide-pin')).toBeVisible();
    }

    const trees = tab('trees');
    const graphs = tab('graphs');
    const theme = page.getByTitle('主题', { exact: true });
    const underlineHeight = (name: string) =>
      tab(name).evaluate((element) => getComputedStyle(element, '::after').height);
    for (const option of ['grafana', 'quantum', 'glass', 'linear']) {
      await theme.selectOption(option);
      await trees.click();
      await graphs.hover();
      await expect.poll(() => underlineHeight('trees')).toBe('2px');
      await expect.poll(() => underlineHeight('graphs')).toBe('auto');
      await expect(graphs).toHaveCSS('border-bottom-width', '0px');
      await graphs.click();
      await expect.poll(() => underlineHeight('graphs')).toBe('2px');
      await expect.poll(() => underlineHeight('trees')).toBe('auto');
      await expect(trees).toHaveCSS('border-bottom-width', '0px');
    }
  });

  test('keeps file names readable at default size and scales columns for narrow panels', async ({}, testInfo) => {
    const left = page.locator('[data-panel-side="left"]');
    for (const name of ['README.md', 'package.json']) {
      const cell = left.locator('.file-table-name').filter({ hasText: name });
      await expect(cell).toBeVisible();
      expect(await cell.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    }
    await expect(left.locator('.file-table-type').first()).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath('default-dual-pane.png') });
    await page.getByTitle('切换为单栏', { exact: true }).click();
    await expect(left.locator('.file-table-type').first()).toBeVisible();
    await page.getByTitle('切换为双栏', { exact: true }).click();
    await page.setViewportSize({ width: 900, height: 700 });
    await expect(left.locator('.file-table-date').first()).toBeHidden();
    await expect(left.locator('.file-table-name').filter({ hasText: 'package.json' })).toBeVisible();
  });

  test('uses standard new/close tab keys and reserves workspace switching for Ctrl+Shift+W', async ({}, testInfo) => {
    const left = page.locator('[data-panel-side="left"]');
    const closeButtons = left.getByTitle('关闭标签 (Ctrl+W)', { exact: true });
    const originalCount = await closeButtons.count();
    await page.keyboard.press('Control+t');
    await expect(closeButtons).toHaveCount(originalCount + 1);
    await expect(page.getByPlaceholder('搜索标签页...')).toBeHidden();
    await page.keyboard.press('Control+p');
    await expect(page.getByPlaceholder('搜索标签页...')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByPlaceholder('搜索标签页...')).toBeHidden();
    await page.keyboard.press('Control+w');
    await expect(closeButtons).toHaveCount(originalCount);
    await expect(page.getByTestId('workspace-search')).toBeHidden();
    await page.keyboard.press('Control+Shift+w');
    await expect(page.getByTestId('workspace-search')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('workspace-switcher.png') });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('workspace-search')).toBeHidden();
    for (let i = 0; i < originalCount; i++) {
      await page.keyboard.press('Control+w');
      await expect(closeButtons).toHaveCount(originalCount - i - 1);
    }
    await expect(left.locator('.file-table-name')).toHaveCount(0);
    await expect(left.getByText('打开工作文件夹', { exact: true })).toBeVisible();
  });

  test('previews full-text results on the opposite side and keeps the result list', async ({}, testInfo) => {
    await page.keyboard.press('Control+Shift+f');
    const left = page.locator('[data-panel-side="left"]');
    const input = left.getByRole('textbox', { name: '全文搜索内容', exact: true });
    await input.fill('product-ux-needle');
    await input.press('Enter');
    const match = left.locator('[data-result-index]').filter({ hasText: 'product-ux-needle' });
    await expect(match).toBeVisible();
    await match.click();
    await expect(match).toBeVisible();
    const right = page.locator('[data-panel-side="right"]');
    await expect(right.getByTitle('关闭预览', { exact: true })).toBeVisible();
    await expect(right.getByText('product-ux-needle', { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('search-and-preview.png') });
    await right.getByTitle('关闭预览', { exact: true }).click();
    await left.getByTitle('关闭面板', { exact: true }).click();
    await navigate('right', source);
    await page.keyboard.press('Control+Shift+f');
    const rightInput = right.getByRole('textbox', { name: '全文搜索内容', exact: true });
    await rightInput.fill('product-ux-needle');
    await rightInput.press('Enter');
    await right.locator('[data-result-index]').filter({ hasText: 'product-ux-needle' }).click();
    await expect(rightInput).toBeVisible();
    await expect(left.getByTitle('关闭预览', { exact: true })).toBeVisible();
  });

  test('copies to the opposite directory while it is showing a file preview', async () => {
    await navigate('right', target);
    const left = page.locator('[data-panel-side="left"]');
    const footer = left.getByTestId('file-list-status');
    await left.locator('.file-table-name').filter({ hasText: 'README.md' }).dblclick();
    await expect(page.locator('[data-panel-side="right"] .markdown-body')).toBeVisible();
    await left.locator('.file-table-name').filter({ hasText: 'copy-check.txt' }).click();
    const copy = footer.getByRole('button', { name: '复制到右侧', exact: true });
    await expect(copy).toHaveAttribute('title', `复制到右侧 (F5)\n${target}`);
    await expect(footer.getByRole('button', { name: '移动到右侧', exact: true })).toHaveAttribute(
      'title',
      `移动到右侧 (F6)\n${target}`,
    );
    await copy.click();
    await expect
      .poll(async () => readFile(join(target, 'copy-check.txt'), 'utf8').catch(() => ''))
      .toBe('file transfer fixture');
    expect(await readFile(join(source, 'copy-check.txt'), 'utf8')).toBe('file transfer fixture');

    const searchFixture = await readFile(join(source, 'search-check.txt'), 'utf8');
    await left.locator('.file-table-name').filter({ hasText: 'search-check.txt' }).click();
    await page.keyboard.press('F5');
    await expect
      .poll(() => readFile(join(target, 'search-check.txt'), 'utf8').catch(() => ''))
      .toBe(searchFixture);
  });

  test('copies selected text and loaded content from the right text preview', async () => {
    // Keep clipboard assertions inside the isolated Electron process.
    await application.evaluate(({ clipboard }) => {
      let copiedText = '';
      clipboard.writeText = async (text) => {
        copiedText = text;
      };
      clipboard.readText = async () => copiedText;
    });
    await page.evaluate(() => document.addEventListener('copy', (event) => event.preventDefault()));

    const left = page.locator('[data-panel-side="left"]');
    const right = page.locator('[data-panel-side="right"]');
    await left.getByText('search-check.txt', { exact: true }).dblclick();
    const preview = right.getByRole('region', { name: '预览文本', exact: true });
    const copy = right.getByRole('button', { name: '复制文本', exact: true });
    await expect(preview.getByText('product-ux-needle', { exact: true })).toBeVisible();
    await expect(preview).toHaveCSS('user-select', 'text');

    const readClipboard = () => application.evaluate(({ clipboard }) => clipboard.readText());
    await copy.click();
    const content = await readFile(join(source, 'search-check.txt'), 'utf8');
    await expect.poll(readClipboard).toBe(content);

    await preview.focus();
    await preview.evaluate((element) => {
      const [first, second] = element.querySelectorAll('code');
      const range = document.createRange();
      range.setStart(first, 0);
      range.setEnd(second, second.childNodes.length);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await page.keyboard.press('Control+c');
    const selectedText = 'first line\nproduct-ux-needle';
    await expect.poll(readClipboard).toBe(selectedText);

    await application.evaluate(({ clipboard }) => clipboard.writeText(''));
    await copy.click();
    await expect.poll(readClipboard).toBe(selectedText);
  });

  test('shows a compact preview notice after a file is deleted and recovers on retry', async () => {
    const path = join(source, 'search-check.txt');
    await writeFile(join(target, 'destination.txt'), '');
    await navigate('right', target);
    const left = page.locator('[data-panel-side="left"]');
    const right = page.locator('[data-panel-side="right"]');
    const preview = right.getByRole('region', { name: '预览文本', exact: true });
    await left.getByText('search-check.txt', { exact: true }).dblclick();
    await expect(preview.getByText('product-ux-needle', { exact: true })).toBeVisible();

    await unlink(path);
    const notice = right.getByTestId('preview-error');
    const status = notice.getByRole('alert');
    const retry = notice.getByRole('button', { name: '重试', exact: true });
    await expect(status).toHaveText('文件已删除或移动');
    await expect(notice.getByText('search-check.txt', { exact: true })).toHaveAttribute('title', path);
    expect(await status.getAttribute('title')).toContain('ENOENT');
    await expect(notice).not.toContainText('ENOENT');
    await expect(notice).not.toContainText(path);
    await expect(preview).toBeHidden();
    await expect(left.getByText('README.md', { exact: true })).toBeVisible();
    expect(
      await notice.locator('span, button').evaluateAll((items) => {
        const bounds = items.map((item) => item.getBoundingClientRect());
        return Math.max(...bounds.map((rect) => rect.top)) < Math.min(...bounds.map((rect) => rect.bottom));
      }),
    ).toBe(true);

    await page.setViewportSize({ width: 800, height: 600 });
    await page.getByTitle('字号', { exact: true }).selectOption('200');
    expect(await notice.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

    await writeFile(path, 'restored preview');
    await retry.press('Enter');
    await expect(preview.getByText('restored preview', { exact: true })).toBeVisible();
    await expect(notice).toBeHidden();
    await writeFile(path, 'updated after retry');
    await expect(preview.getByText('updated after retry', { exact: true })).toBeVisible();
    await right.getByTitle('关闭预览', { exact: true }).click();
    await expect(right.getByText('destination.txt', { exact: true })).toBeVisible();
  });

  test('shows directional footer actions only when the opposite folder is available', async () => {
    const left = page.locator('[data-panel-side="left"]');
    const right = page.locator('[data-panel-side="right"]');
    const footer = left.getByTestId('file-list-status');
    const file = left.locator('.file-table-name').filter({ hasText: 'README.md' });
    const copy = footer.getByRole('button', { name: '复制到右侧', exact: true });
    const transferActions = footer.getByRole('button', { name: /^(复制|移动)到/ });
    await file.click();
    await expect(footer.getByRole('status')).toHaveText('已选 1 项');
    await expect(transferActions).toHaveCount(0);

    await navigate('right', root);
    await expect(copy).toHaveAttribute('title', `复制到右侧 (F5)\n${root}`);
    await right.getByText('发布目录', { exact: true }).dblclick();
    await expect(copy).toHaveAttribute('title', `复制到右侧 (F5)\n${target}`);
    await navigate('right', root);
    await right.locator('.file-table-name').filter({ hasText: '发布目录' }).click();
    await expect(
      right.getByTestId('file-list-status').getByRole('button', { name: '复制到左侧', exact: true }),
    ).toHaveAttribute('title', `复制到左侧 (F5)\n${source}`);

    await page.setViewportSize({ width: 800, height: 700 });
    await page.getByTitle('字号', { exact: true }).selectOption('200');
    await expect(copy).toBeVisible();
    expect(await footer.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

    await page.getByTitle('切换为单栏', { exact: true }).click();
    await file.click();
    await expect(footer.getByRole('status')).toHaveText('已选 1 项');
    await expect(transferActions).toHaveCount(0);
  });

  test('drag modifiers and destinations agree while the target pane previews another folder', async () => {
    await expect(
      page.locator('[data-panel-side="left"] .file-table-name').filter({ hasText: 'drag-default.txt' }),
    ).toBeVisible();
    await navigate('right', target);
    await page
      .locator('[data-panel-side="left"] .file-table-name')
      .filter({ hasText: 'README.md' })
      .dblclick();
    await expect(page.locator('[data-panel-side="right"] .markdown-body')).toBeVisible();
    for (const modifier of ['default', 'ctrl', 'shift']) {
      const file = join(source, `drag-${modifier}.txt`);
      const destination = join(target, `drag-${modifier}.txt`);
      const content = page.getByTestId('panel-content-right');
      const row = page
        .locator('[data-panel-side="left"] .file-table-row')
        .filter({ hasText: `drag-${modifier}.txt` });
      if (modifier === 'ctrl') await page.keyboard.down('Control');
      try {
        if (modifier === 'shift') {
          // Chromium may interpret Shift held before mousedown as text selection;
          // start the drag first, then change its intent before entering the target.
          const from = await row.boundingBox();
          const to = await content.boundingBox();
          expect(from).not.toBeNull();
          expect(to).not.toBeNull();
          await page.mouse.move(from!.x + 12, from!.y + 15);
          await page.mouse.down();
          await page.mouse.move(from!.x + 30, from!.y + 15, { steps: 3 });
          await page.keyboard.down('Shift');
          await page.mouse.move(to!.x + 180, to!.y + 250, { steps: 5 });
          await page.mouse.move(to!.x + 181, to!.y + 250);
          await page.mouse.up();
        } else {
          await row.dragTo(content, { sourcePosition: { x: 12, y: 15 }, targetPosition: { x: 180, y: 250 } });
        }
      } finally {
        await page.mouse.up();
        await page.keyboard.up('Control');
        await page.keyboard.up('Shift');
      }
      await expect.poll(() => readFile(destination, 'utf8').catch(() => '')).toBe(modifier);
      await expect
        .poll(() =>
          stat(file).then(
            () => true,
            () => false,
          ),
        )
        .toBe(modifier !== 'shift');
    }
  });

  test('searches the displayed preview folder rather than the previous browsing folder', async () => {
    await navigate('right', target);
    const left = page.locator('[data-panel-side="left"]');
    const right = page.locator('[data-panel-side="right"]');
    await left.locator('.file-table-name').filter({ hasText: 'README.md' }).dblclick();
    await right.locator('.markdown-body').click();
    await page.keyboard.press('Control+Shift+f');
    const input = right.getByRole('textbox', { name: '全文搜索内容', exact: true });
    await input.fill('product-ux-needle');
    await input.press('Enter');
    await expect(right.locator('[data-result-index]').filter({ hasText: 'product-ux-needle' })).toBeVisible();
    await right.getByTitle('关闭面板', { exact: true }).click();
    await left.locator('.file-table-name').filter({ hasText: 'README.md' }).dblclick();
    await right.locator('.markdown-body').click();
    await page.keyboard.press('Control+f');
    const quickSearch = right.getByRole('textbox', { name: '搜索文件和文件夹', exact: true });
    await quickSearch.fill('package.json');
    await expect(right.getByText('package.json', { exact: true }).last()).toBeVisible();
  });

  test('keyboard sorting does not open files or type into the file filter', async () => {
    const left = page.locator('[data-panel-side="left"]');
    const sortButton = left.getByTitle('按名称降序排序', { exact: true });
    await sortButton.focus();
    await page.keyboard.press('Enter');
    await expect(left.getByTitle('按名称升序排序', { exact: true })).toBeVisible();
    await page.keyboard.press('Space');
    await expect(left.getByTitle('按名称降序排序', { exact: true })).toBeVisible();
    await expect(left.locator('.file-table-row .file-table-name')).toHaveCount(7);
    await expect(page.getByTitle('关闭预览', { exact: true })).toHaveCount(0);
  });
});
