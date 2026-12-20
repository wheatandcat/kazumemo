import { defineConfig, devices } from '@playwright/test';

// BASE_URL を指定すると、そのURL（Cloudflare の Preview / 本番）に対してスモークテストを実行する。
// 未指定の場合は `npm run build` 済みの dist を `npm run preview` で配信して実行する。
// データはテスト用ブラウザの IndexedDB にだけ保存されるので、本番に対して実行しても影響はない。
const baseURL = process.env.BASE_URL || 'http://localhost:4321';

export default defineConfig({
  testDir: './tests/smoke',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    baseURL,
    locale: 'ja-JP',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      // スマホ向けアプリなのでモバイル表示で確認する
      name: 'mobile-chromium',
      use: { ...devices['Pixel 7'] },
    },
  ],
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command: 'npm run preview',
        url: baseURL,
        reuseExistingServer: !process.env.CI,
      },
});
