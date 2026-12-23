// Isolated browser QA with mocked authentication and read-only fixtures.
const { chromium, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

const output = process.env.UI_TEST_OUTPUT || path.resolve(__dirname, '../../../artifacts/visual-editor');
const removedPaths = ['/app-content', '/home-content', '/home-showcase', '/ui/themes', '/ui/animations', '/ui/campaigns', '/ui/pages/offersHome'];

async function main() {
  const installed = process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'ms-playwright/chromium-1234/chrome-win64/chrome.exe');
  const browser = await chromium.launch({ headless: true, ...(installed && fs.existsSync(installed) ? { executablePath: installed } : {}) });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
    await context.addInitScript(() => localStorage.setItem('admin_refresh_token', 'isolated-qa-session'));
    const page = await context.newPage();
    await page.route('**/*', route => {
      const request = route.request();
      if (!['fetch', 'xhr'].includes(request.resourceType())) return route.continue();
      const pathname = new URL(request.url()).pathname;
      if (pathname.endsWith('/auth/refresh')) {
        return route.fulfill({ json: { success: true, accessToken: 'qa-only', refreshToken: 'isolated-qa-session' } });
      }
      if (pathname.endsWith('/auth/me')) {
        return route.fulfill({ json: { success: true, admin: { _id: '507f1f77bcf86cd799439011', name: 'Navigation QA', role: 'admin', isActive: true } } });
      }
      return route.fulfill({ json: { success: true, data: {}, attention: {} } });
    });

    const dashboard = new URL('/', process.env.UI_TEST_URL || 'http://localhost:5173');
    await page.goto(dashboard.href);
    const sidebar = page.getByRole('complementary', { name: 'Sidebar', exact: true });
    await expect(sidebar.getByRole('link', { name: 'Overview', exact: true })).toBeVisible();
    for (const route of removedPaths) await expect(page.locator('a[href="' + route + '"]')).toHaveCount(0);

    fs.mkdirSync(output, { recursive: true });
    for (const width of [320, 390, 768]) {
      await page.setViewportSize({ width, height: 844 });
      const menu = page.getByRole('button', { name: 'Open navigation menu', exact: true });
      await menu.click();
      const drawer = page.getByRole('dialog');
      await expect(drawer.getByRole('link', { name: 'Overview', exact: true })).toBeVisible();
      for (const route of removedPaths) await expect(drawer.locator('a[href="' + route + '"]')).toHaveCount(0);
      if (width === 390) await page.screenshot({ path: path.join(output, 'admin-menu-mobile.png'), fullPage: true });
      await page.keyboard.press('Escape');
      await expect(drawer).not.toBeVisible();
      await expect(menu).toBeFocused();
    }

    for (const route of removedPaths) {
      await page.goto(new URL(route, dashboard).href);
      await expect(page.getByRole('link', { name: 'Back to dashboard' })).toBeVisible();
    }
    fs.writeFileSync(path.join(output, 'browser-qa.json'), JSON.stringify({ passed: true, isolatedApi: true, realDataChanged: false, removedPaths }, null, 2));
    console.log('PASS: removed pages are absent from admin routes and navigation.');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
