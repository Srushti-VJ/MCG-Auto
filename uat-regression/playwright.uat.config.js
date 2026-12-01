// UAT regression config (post Node.js upgrade). Run: npx playwright test -c uat-regression/playwright.uat.config.js
const { defineConfig, devices } = require('@playwright/test');
const { ENV } = require('./data/routes');

const browserMatrix = /(01-smoke|07-footer-cr)\.spec\.js/; // PM item 6: smoke runs on every browser/device
module.exports = defineConfig({
  testDir: './tests',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  retries: 1, // one retry to separate flakiness from real defects
  workers: 4,
  outputDir: '../reports/evidence/test-output',
  reporter: [
    ['list'],
    ['html', { outputFolder: '../reports/evidence/html-report', open: 'never' }],
    ['json', { outputFile: '../reports/raw/playwright-results.json' }],
  ],
  use: {
    baseURL: ENV.UAT,
    headless: true,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    video: 'retain-on-failure',
    ignoreHTTPSErrors: false,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 1440, height: 900 } }, testMatch: browserMatrix },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 } }, testMatch: browserMatrix },
    { name: 'tablet-ipad', use: { ...devices['iPad (gen 7)'] }, testMatch: browserMatrix },
    { name: 'mobile-pixel7', use: { ...devices['Pixel 7'] }, testMatch: browserMatrix },
    { name: 'mobile-iphone14', use: { ...devices['iPhone 14'] }, testMatch: browserMatrix },
  ],
});
