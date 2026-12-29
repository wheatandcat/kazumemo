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
  await open(page, userHref!);
  await expect(page.getByText('参加している項目はありません。')).toBeVisible();
  await expect(page.locator('#zero-toggle')).toBeHidden();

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
  for (const [tab, period, total] of [
    ['今日', '今日', '1'],
    ['昨日', '昨日', '0'],
    ['今月', '2026年12月', '1'],
    ['先月', '2026年11月', '0'],
  ]) {
    await page.getByRole('tab', { name: tab, exact: true }).click();
    const heading = `${period}の内訳　計${total}回`;
    await expect(page.getByRole('heading', { name: heading })).toBeVisible();
    if (tab === '昨日') {
      await expect(page.getByText('昨日の記録はありません')).toBeVisible();
      await expect(page.getByRole('button', { name: '0回の項目（1）を表示' })).toBeVisible();
      await expect(page.locator('#hbars')).toBeHidden();
      continue;
    }
    await expect(page.locator('#zero-toggle')).toBeHidden();
    await expect(page.locator('#hbars')).toHaveAccessibleName(new RegExp(`${period}の内訳\\s+計${total}回`));
    await expect(page.locator('#hbars .hbar-value')).toHaveText(total);
  }

  // 同じ項目を1人用に切り替えると、回数そのものがボタンになる
  await open(page, '/users/');
  await expect(userRow).toContainText('スモーク');
  await page.locator('#solo-switch').click();
  await page.locator('#solo-apply').click();
  await expect(page.locator('#solo-switch')).toBeChecked();
  await open(page, '/');
  await expect(counter).toHaveText('1回');
  await expect(counter).toHaveAccessibleName('スモーク：テスト項目 1回。タップで1回追加、長押しで1回減らす');
  await expect(card.locator('.badge, [data-part="initial"]')).toHaveCount(0);
  await counter.press('-');
  await expect(counter).toHaveText('0回');
  await counter.tap();
  await expect(counter).toHaveText('1回');
  await counter.press('Enter');
  await expect(counter).toHaveText('2回');

  await open(page, '/users/');
  await expect(page.locator('#solo-switch')).toBeChecked();
  await page.locator('#solo-switch').uncheck();
  await open(page, '/');
  await expect(counter.locator('.badge')).toHaveText('2');
  await expect(counter.locator('[data-part="initial"]')).toHaveText('ス');

  await page.waitForLoadState('networkidle').catch(() => undefined);
  expect(errors, 'ブラウザでエラーが発生している').toEqual([]);
});

test('狭い画面で両方のユーザー画面に期間と内訳の合計が収まる', async ({ page }) => {
  const today = Date.parse('2027-02-03T12:00:00+09:00');
  await page.clock.setFixedTime(new Date(today));
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page, '/users/');

  // 大きな合計も通常の復元経路から用意する。今日の4回は2項目に分ける。
  const fields = { createdAt: today, updatedAt: today, deletedAt: null, syncedAt: 0 };
  const user = { ...fields, id: 'user', name: 'スモーク', color: '#667755' };
  const items = ['掃除', '洗濯', '買い物'].map((name, i) => ({
    ...fields, id: name, name, userIds: [user.id], tagIds: [], sortOrder: i,
  }));
  function events(date: string, itemId: string, count: number) {
    return Array.from({ length: count }, (_, i) => ({
      id: `${date}-${itemId}-${i}`, itemId, userId: user.id, month: date.slice(0, 7),
      delta: 1, at: Date.parse(`${date}T10:00:00+09:00`), deviceId: 'test', syncedAt: 0,
    }));
  }
  const backup = {
    app: 'kazumemo', schemaVersion: 3, exportedAt: today, users: [user], items, tags: [],
    events: [
      ...events('2027-02-03', '掃除', 1), ...events('2027-02-03', '洗濯', 3),
      ...events('2027-02-01', '掃除', 96), ...events('2027-01-01', '洗濯', 1000),
    ],
  };
  await page.locator('#import-file').setInputFiles({
    name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  });
  await expect(page.locator('#user-count')).toHaveText('登録済み・1人');
  await page.locator('#user-list .user-row').click();

  for (const mode of ['複数人用', '1人用']) {
    if (mode === '1人用') {
      await open(page, '/users/');
      await page.getByRole('switch').click();
      await page.getByRole('button', { name: '決定' }).click();
      await open(page, '/users/');
    }
    const tabs = page.getByRole('tablist', { name: '期間' });
    for (const [period, total, rows] of [
      ['今日', 4, ['3', '1']], ['昨日', 0, []],
      ['今月', 100, ['97', '3', '0']], ['先月', 1000, ['1000', '0', '0']],
    ] as const) {
      if (period !== '今日') await tabs.getByRole('tab', { name: period }).click();
      const heading = page.getByRole('heading', { name: `${period}の内訳　計${total}回` });
      await expect(heading).toBeInViewport({ ratio: 1 });
      await expect(tabs).toBeInViewport({ ratio: 1 });
      await expect(page.locator('#hbars .hbar-value')).toHaveText([...rows]);
      const toggle = page.locator('#zero-toggle');
      if (period === '今日' || period === '昨日') {
        const names = period === '今日' ? ['買い物'] : ['掃除', '洗濯', '買い物'];
        await expect(toggle).toHaveAccessibleName(`0回の項目（${names.length}）を表示`);
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(page.locator('#zero-hbars')).toBeHidden();
        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');
        await expect(page.locator('#zero-hbars')).toBeVisible();
        await expect(page.locator('#zero-hbars .hbar-name')).toHaveText(names);
        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(page.locator('#zero-hbars')).toBeHidden();
      } else {
        await expect(toggle).toBeHidden();
      }
      const h = (await heading.boundingBox())!;
      const t = (await tabs.boundingBox())!;
      expect(h.x + h.width <= t.x || h.y + h.height <= t.y).toBe(true);
    }
  }
});

async function openSoloList(page: Page, names: string[], counts: number[]) {
  const at = Date.parse('2026-12-15T12:00:00+09:00');
  await page.clock.setFixedTime(new Date(at));
  const fields = { createdAt: at, updatedAt: at, deletedAt: null, syncedAt: 0 };
  const user = { ...fields, id: 'solo', name: 'スモーク', color: '#457844' };
  const items = names.map((name, i) => ({
    ...fields, id: `item-${i}`, name, userIds: [user.id], tagIds: [], sortOrder: i,
  }));
  const events = counts.flatMap((count, i) => Array.from({ length: count }, (_, n) => ({
    id: `event-${i}-${n}`, itemId: items[i].id, userId: user.id, month: '2026-12',
    delta: 1, at: at - count + n, deviceId: 'smoke', syncedAt: 0,
  })));
  await open(page, '/users/');
  await page.locator('#import-file').setInputFiles({
    name: 'smoke.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ app: 'kazumemo', schemaVersion: 3, exportedAt: at, users: [user], items, tags: [], events })),
  });
  await expect(page.locator('#user-count')).toHaveText('登録済み・1人');
  await page.locator('#solo-switch').click();
  await page.locator('#solo-apply').click();
  await expect(page.locator('#solo-switch')).toBeChecked();
  await open(page, '/');
  return items;
}

test('1人用の長い項目名は2行まで表示し、同じ行の回数ボタンがそろう', async ({ page }) => {
  const names = ['洗濯', 'あいうえお'.repeat(3), 'かきくけこ'.repeat(6), 'W8'.repeat(15), '掃除', '料理'];
  await openSoloList(page, names, names.map(() => 0));
  const cards = page.locator('.is-solo .item-card');
  await expect(cards.locator('.item-name span')).toHaveText(names);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  // 短い名前だけの行は、変更前の1行表示と同じ高さを保つ。
  const shortCard = cards.nth(4);
  const oldStyle = await page.addStyleTag({ content: `
    .is-solo .item-card { justify-content: normal; }
    .is-solo .item-name span { display: block; white-space: nowrap; overflow-wrap: normal; -webkit-line-clamp: none; }
  ` });
  const oldHeight = (await shortCard.boundingBox())!.height;
  await oldStyle.evaluate((style) => style.parentNode!.removeChild(style));

  const layout = await cards.evaluateAll((cards) => cards.map((card) => {
    const label = card.querySelector<HTMLElement>('.item-name span')!;
    const rect = card.getBoundingClientRect();
    const text = label.getBoundingClientRect();
    const style = getComputedStyle(label);
    return {
      height: rect.height, buttonTop: card.querySelector('.counter')!.getBoundingClientRect().top,
      labelHeight: text.height, clipped: label.scrollHeight > label.clientHeight,
      fitsWidth: text.left >= rect.left && text.right <= rect.right && label.scrollWidth <= label.clientWidth,
      clamp: style.webkitLineClamp, overflow: style.overflow,
    };
  }));
  const [short, full, long, ascii] = layout;
  for (const label of [full, long, ascii]) {
    expect(label.labelHeight).toBeCloseTo(2 * short.labelHeight, 0);
    expect(label.fitsWidth).toBe(true);
  }
  expect(full.clipped).toBe(false);
  for (const label of [long, ascii]) {
    expect(label.clipped).toBe(true);
    expect(label.clamp).toBe('2');
    expect(label.overflow).toBe('hidden');
  }
  for (let i = 0; i < layout.length; i += 2) {
    expect(layout[i].height).toBe(layout[i + 1].height);
    expect(layout[i].buttonTop).toBe(layout[i + 1].buttonTop);
  }
  expect(layout[4].height).toBe(oldHeight);
});

test('1人用の8項目が2列で押せ、回数ボタンと余白の長押しを使い分けられる', async ({ page }) => {
  const counts = [0, 10, 100, 0, 0, 0, 0, 0];
  const items = await openSoloList(page, counts.map((_, i) => `項目${i + 1}`), counts);

  const cards = page.locator('.is-solo .item-card');
  const buttons = cards.locator('.counter');
  await expect(buttons).toHaveText(counts.map((count) => `${count}回`));
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // 座標を直接調べ、Playwright の自動スクロールで固定バーとの重なりを見逃さない。
  const centers = await buttons.evaluateAll((buttons) => buttons.map((button) => {
    const rect = button.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const card = button.closest('.item-card')!.getBoundingClientRect();
    const fits = Array.from(button.children).every((part) => {
      const range = document.createRange();
      range.selectNodeContents(part);
      const text = range.getBoundingClientRect();
      return text.width > 0 && text.height > 0 && text.left >= rect.left && text.right <= rect.right
        && text.top >= rect.top && text.bottom <= rect.bottom;
    });
    return { x, y, fits: fits && rect.left >= card.left && rect.right <= card.right,
      reachable: button.contains(document.elementFromPoint(x, y)) };
  }));
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  for (let i = 0; i < centers.length; i += 2) {
    const [left, right] = centers.slice(i, i + 2);
    expect(left.x).toBeLessThan(right.x);
    expect(left.y).toBe(right.y);
    if (i > 0) expect(left.y).toBeGreaterThan(centers[i - 2].y);
    for (const center of [left, right]) {
      expect(center.reachable).toBe(true);
      expect(center.fits).toBe(true);
    }
  }
  await page.touchscreen.tap(centers[7].x, centers[7].y);
  await expect(buttons.nth(7)).toHaveText('1回');
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  // 10回のボタンを長押しして離しても、減算は1回だけ。
  await buttons.nth(1).click({ delay: 650 });
  await expect(buttons.nth(1)).toHaveText('9回');

  // 同じカードの左余白を長押しし、先頭カードの左半分へ移動する。
  const source = await cards.nth(1).boundingBox();
  const first = await cards.first().boundingBox();
  await page.mouse.move(source!.x + 5, source!.y + source!.height / 2);
  await page.mouse.down();
  await expect(cards.nth(1)).toHaveClass(/is-dragging/);
  await page.mouse.move(first!.x + first!.width / 4, first!.y + first!.height / 2);
  await page.mouse.up();
  await expect(cards.locator('.item-name')).toHaveText([items[1].name, items[0].name, ...items.slice(2).map((item) => item.name)]);
  await expect(buttons).toHaveText(['9回', '0回', '100回', '0回', '0回', '0回', '0回', '1回']);

  // ドラッグ直後のクリック抑止が解けた後、並び替えた項目名をタップする。
  await expect(async () => {
    await cards.first().locator('.item-name').tap({ timeout: 1000 });
    await expect(page).toHaveURL(/\/items\/detail\/\?id=item-1$/, { timeout: 1000 });
  }).toPass({ timeout: 5000 });
  await expect(page.locator('#name')).toHaveText(items[1].name);
  await expect(page.locator('#total')).toHaveText('9');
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
