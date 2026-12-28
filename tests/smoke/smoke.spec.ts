import { expect, test, type Page } from '@playwright/test';

test.use({ timezoneId: 'Asia/Tokyo' });

/**
 * 未捕捉の例外と、自オリジン由来の console.error を集める。
 * Google Fonts など外部オリジンのエラーはフレークを避けるため対象外にする。
 */
function collectErrors(page: Page, baseURL: string): string[] {
  const origin = new URL(baseURL).origin;
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const url = msg.location().url;
    if (url && !url.startsWith(origin)) return;
    errors.push(`console.error: ${msg.text()}`);
  });
  return errors;
}

async function open(page: Page, path: string) {
  const response = await page.goto(path, { waitUntil: 'load' });
  expect(response, `${path} のレスポンスがない`).not.toBeNull();
  expect(response!.status(), `${path} のHTTPステータス`).toBeLessThan(400);
}

type Target = {
  path: string;
  // ページが正しく描画されていることを確認する（データが空の状態）
  check: (page: Page) => Promise<void>;
};

const targets: Target[] = [
  {
    path: '/',
    check: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'かずメモ' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'まずはユーザーを登録' })).toBeVisible();
    },
  },
  {
    path: '/users/',
    check: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'ユーザー' })).toBeVisible();
      await expect(page.locator('#user-name')).toBeVisible();
      await expect(page.locator('#user-count')).toHaveText('登録済み・0人');
    },
  },
  {
    path: '/users/detail/',
    check: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'ユーザー詳細' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'ユーザーが見つかりません' })).toBeVisible();
    },
  },
  {
    path: '/items/new/',
    check: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: '項目を追加' })).toBeVisible();
      await expect(page.getByText('ユーザーがまだいません。')).toBeVisible();
    },
  },
  {
    path: '/items/detail/',
    check: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: '項目詳細' })).toBeVisible();
      await expect(page.getByRole('heading', { name: '項目が見つかりません' })).toBeVisible();
    },
  },
];

for (const target of targets) {
  test(`${target.path} が表示できる`, async ({ page, baseURL }) => {
    const errors = collectErrors(page, baseURL!);
    await open(page, target.path);
    await target.check(page);
    await page.waitForLoadState('networkidle').catch(() => undefined);
    expect(errors, 'ブラウザでエラーが発生している').toEqual([]);
  });
}

test('ユーザー追加 → 項目追加 → タップで +1 が反映される', async ({ page, baseURL }) => {
  const errors = collectErrors(page, baseURL!);

  await page.clock.setFixedTime(new Date('2026-12-31T23:59:59+09:00'));

  // ユーザーを追加
  await open(page, '/users/');
  await page.locator('#user-name').fill('スモーク');
  await page.getByRole('button', { name: '追加', exact: true }).click();
  await expect(page.locator('#user-count')).toHaveText('登録済み・1人');
  const userRow = page.locator('#user-list .user-row');
  await expect(userRow).toContainText('スモーク');
  const userHref = await userRow.getAttribute('href');

  // 項目を追加（ユーザーは初期状態で全員選択されている）
  await open(page, '/items/new/');
  await page.locator('#item-name').fill('テスト項目');
  await page.getByRole('button', { name: 'リストに登録する' }).click();
  await page.waitForURL((url) => url.pathname === '/');

  // タップで +1
  const card = page.locator('.item-card', { hasText: 'テスト項目' });
  await expect(card).toBeVisible();
  const counter = card.locator('.counter');
  await expect(counter.locator('.badge')).toHaveText('0');
  await counter.click();
  await expect(counter.locator('.badge')).toHaveText('1');
  await expect(card.locator('.item-total b')).toHaveText('1');
  // 開いたまま年をまたいだ直後のタップは新しい月に入る。
  await page.clock.setFixedTime(new Date('2027-01-01T00:00:01+09:00'));
  await counter.click();
  await expect(page.locator('[data-month-label]')).toHaveText('2027年1月');
  await expect(counter.locator('.badge')).toHaveText('1');
  await counter.click();
  await expect(counter.locator('.badge')).toHaveText('2');
  // 自動切替の翌月にタブが再生成されても、その月に記録する。
  await page.clock.setFixedTime(new Date('2027-02-01T08:00:00+09:00'));
  await page.reload();
  await expect(page.locator('[data-month-label]')).toHaveText('2027年2月');
  await expect(counter.locator('.badge')).toHaveText('0');
  await counter.click();
  await expect(counter.locator('.badge')).toHaveText('1');
  await page.getByRole('button', { name: '前の月' }).click();
  await expect(counter.locator('.badge')).toHaveText('2');
  await page.getByRole('button', { name: '前の月' }).click();
  await expect(counter.locator('.badge')).toHaveText('1');
  const itemHref = await card.locator('a.item-name').getAttribute('href');

  // 詳細画面にも回数が反映される
  await open(page, itemHref!);
  await expect(page.locator('#name')).toHaveText('テスト項目');
  await expect(page.locator('#total')).toHaveText('1');

  await open(page, userHref!);
  await expect(page.getByRole('heading', { name: 'ユーザーが見つかりません' })).toBeHidden();
  await expect(page.getByText('スモーク').first()).toBeVisible();

  await page.waitForLoadState('networkidle').catch(() => undefined);
  expect(errors, 'ブラウザでエラーが発生している').toEqual([]);
});

test('月をまたいで復帰すると今月だけが切り替わる', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-31T23:59:59+09:00'));
  await open(page, '/');
  const label = page.locator('[data-month-label]');
  await expect(label).toHaveText('2026年12月');

  await page.clock.setFixedTime(new Date('2027-01-01T00:00:01+09:00'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(label).toHaveText('2027年1月');

  await page.getByRole('button', { name: '前の月' }).click();
  await page.clock.setFixedTime(new Date('2027-02-01T08:00:00+09:00'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(label).toHaveText('2026年12月');
});

test('/version.json がコミットSHAを返す', async ({ request }) => {
  // version.json は GitHub Actions のデプロイ時にだけ出力するので、ローカル実行では確認しない
  test.skip(!process.env.EXPECTED_SHA, 'EXPECTED_SHA 未指定');
  const res = await request.get(`/version.json?ts=${Date.now()}`);
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ sha: process.env.EXPECTED_SHA });
});
