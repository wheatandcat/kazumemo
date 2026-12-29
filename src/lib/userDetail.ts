/**
 * ユーザー詳細の描画（UserDetailView.astro とセットで使う）。
 * ユーザー詳細画面と、1人用のユーザータブで共用する。
 */

import { renderDailyChart } from './dailyChart';
import {
  addMonths,
  currentMonth,
  dayLabel,
  daysInMonth,
  getSelectedMonth,
  monthLabel,
  recentMonths,
  shortMonthLabel,
} from './month';
import { bindDangerButton, byId, fromTemplate, initialOf, part, setColor } from './render';
import { countOf, dailyOf, deleteUser, itemsOf, updateUser, userTotal, watch, type Snapshot, type User } from './repo';

type Options = {
  /** 表示するユーザーの id。null なら何も表示しない */
  userId: string | null;
  /** 描画のたびに呼ぶ。ユーザーが見つからなければ undefined */
  onRender?: (user: User | undefined, s: Snapshot) => void;
  /** 編集シートからユーザーを削除した後に呼ぶ */
  onDeleted: () => void;
};

const TAB_LABELS = { today: '今日', yesterday: '昨日', month: '今月', prev: '先月' };
type Tab = keyof typeof TAB_LABELS;

function signed(n: number): string {
  if (n > 0) return `+${n}`;
  if (n < 0) return `−${-n}`;
  return '±0';
}

function getToday(): Date {
  return new Date();
}

function getYesterday(): Date {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1);
}

/** date の日にユーザーがその項目を数えた回数 */
function dayCount(s: Snapshot, u: User, itemId: string, date: Date): number {
  return dailyOf(s, currentMonth(date), itemId, u.id)[date.getDate() - 1] ?? 0;
}

/** date の日にユーザーが数えた回数（全項目の合計） */
function dayTotal(s: Snapshot, u: User, date: Date): number {
  return itemsOf(s, u).reduce((sum, item) => sum + dayCount(s, u, item.id, date), 0);
}

function dateLabel(d: Date): string {
  return dayLabel(currentMonth(d), d.getDate());
}

export function mountUserDetail(opts: Options): { setUserId(id: string | null): void } {
  let id = opts.userId;
  const month = getSelectedMonth();
  const prevMonth = addMonths(month, -1);
  let thisMonth: string;
  let trendMonths: string[];
  let unsubscribe: (() => void) | undefined;
  const sheet = byId<HTMLDialogElement>('edit-sheet');
  const editForm = byId<HTMLFormElement>('edit-form');
  const editName = byId<HTMLInputElement>('edit-name');
  const zeroToggle = byId('zero-toggle');
  let showZeros = false;
  let tab: Tab = 'today';
  let range: 'month' | 'day' = 'month';
  let snap: Snapshot | null = null;
  let user: User | undefined;

  function renderDays(s: Snapshot, u: User) {
    const today = getToday();
    const yesterday = getYesterday();
    const label = (prefix: string, d: Date) => `${prefix}・${dateLabel(d)}`;
    byId('today-label').textContent = label('今日', today);
    byId('today').textContent = String(dayTotal(s, u, today));
    byId('yesterday-label').textContent = label('昨日', yesterday);
    byId('yesterday').textContent = String(dayTotal(s, u, yesterday));
  }

  function renderItems(s: Snapshot, u: User) {
    // 今日・昨日はその日の回数、今月・先月は選択中の月とその前月の回数
    const day = tab === 'today' ? getToday() : tab === 'yesterday' ? getYesterday() : null;
    const target = tab === 'prev' ? prevMonth : month;
    const periodLabel = day ? dateLabel(day) : monthLabel(target);
    const rows = itemsOf(s, u)
      .map((item) => ({
        name: item.name,
        value: day ? dayCount(s, u, item.id, day) : countOf(s, target, item.id, u.id),
      }))
      .sort((a, b) => b.value - a.value);
    const total = rows.reduce((sum, row) => sum + row.value, 0);
    const period = !day && month !== thisMonth ? periodLabel : TAB_LABELS[tab];
    const heading = `${period}の内訳　計${total}回`;
    byId('breakdown-title').textContent = heading;
    const max = Math.max(1, ...rows.map((r) => r.value));
    const recorded = day ? rows.filter((r) => r.value > 0) : rows;
    const zeros = day ? rows.filter((r) => r.value === 0) : [];
    const empty = byId('hbars-empty');
    empty.hidden = recorded.length > 0;
    empty.textContent = rows.length === 0 ? '参加している項目はありません。'
      : tab === 'today' ? '今日はまだ記録がありません' : '昨日の記録はありません';

    if (!zeros.length) showZeros = false;
    zeroToggle.hidden = zeros.length === 0;
    zeroToggle.textContent = `0回の項目（${zeros.length}）を${showZeros ? '閉じる' : '表示'}`;
    zeroToggle.setAttribute('aria-expanded', String(showZeros));

    const dateDetail = period === periodLabel ? '' : `（${periodLabel}）`;
    function renderBars(box: HTMLElement, values: typeof rows) {
      box.hidden = values.length === 0;
      box.setAttribute('aria-label', `${heading}${dateDetail}：${values.map((r) => `${r.name} ${r.value}回`).join('、')}`);
      box.replaceChildren(...values.map((r) => {
        const row = fromTemplate('tpl-hbar');
        part(row, 'name').textContent = r.name;
        part(row, 'fill').style.width = `${Math.round((r.value / max) * 100)}%`;
        part(row, 'value').textContent = String(r.value);
        return row;
      }));
    }
    renderBars(byId('hbars'), recorded);
    renderBars(byId('zero-hbars'), showZeros ? zeros : []);
    for (const t of document.querySelectorAll<HTMLButtonElement>('[data-tab]')) {
      t.setAttribute('aria-selected', String(t.dataset.tab === tab));
    }
  }

  function renderDaily(s: Snapshot, u: User) {
    // 項目ごとの日別回数を合算して、ユーザーの1日あたりの合計にする
    const values = new Array<number>(daysInMonth(thisMonth)).fill(0);
    for (const item of itemsOf(s, u)) {
      dailyOf(s, thisMonth, item.id, u.id).forEach((n, i) => (values[i] += n));
    }
    renderDailyChart(byId('trend-day'), thisMonth, [{ name: u.name, color: u.color, values }]);
  }

  function renderTrend(s: Snapshot, u: User) {
    byId('trend-month').hidden = range !== 'month';
    byId('trend-day').hidden = range !== 'day';
    for (const t of document.querySelectorAll<HTMLButtonElement>('[data-range]')) {
      t.setAttribute('aria-selected', String(t.dataset.range === range));
    }
    if (range === 'day') {
      renderDaily(s, u);
      return;
    }

    const values = trendMonths.map((m) => userTotal(s, m, u));
    const max = Math.max(1, ...values);
    const box = byId('vbars');
    box.setAttribute('aria-label', `月ごとの合計：${trendMonths.map((m, i) => `${shortMonthLabel(m)} ${values[i]}回`).join('、')}`);
    box.replaceChildren(
      ...values.map((v, i) => {
        const bar = fromTemplate('tpl-vbar');
        bar.classList.toggle('is-current', i === trendMonths.length - 1);
        part(bar, 'value').textContent = String(v);
        part(bar, 'col').style.height = `${Math.round((v / max) * 130)}px`;
        return bar;
      }),
    );
    byId('vbars-labels').replaceChildren(
      ...trendMonths.map((m, i) => {
        const label = document.createElement('span');
        label.textContent = shortMonthLabel(m);
        label.classList.toggle('is-current', i === trendMonths.length - 1);
        return label;
      }),
    );
  }

  function render() {
    const nowMonth = currentMonth();
    if (nowMonth !== thisMonth) {
      unsubscribe?.();
      snap = null;
      thisMonth = nowMonth;
      trendMonths = recentMonths(thisMonth, 6);
      const watchMonths = [...new Set([...trendMonths, month, prevMonth])];
      unsubscribe = watch(watchMonths, (s) => {
        snap = s;
        render();
      });
      return;
    }
    if (!snap) return;
    user = id === null ? undefined : snap.users.find((u) => u.id === id);
    byId('detail').hidden = !user;
    byId('edit-btn').hidden = !user;
    opts.onRender?.(user, snap);
    if (!user) return;

    setColor(byId('detail'), user.color);
    const av = byId('avatar');
    setColor(av, user.color);
    av.textContent = initialOf(user.name);
    byId('name').textContent = user.name;
    byId('sub').textContent = `${itemsOf(snap, user).length}つの項目をカウント中`;

    const total = userTotal(snap, month, user);
    byId('total-label').textContent = `${monthLabel(month)}の合計`;
    byId('total').textContent = String(total);
    byId('diff').textContent = signed(total - userTotal(snap, prevMonth, user));

    renderDays(snap, user);
    renderItems(snap, user);
    renderTrend(snap, user);
  }

  for (const t of document.querySelectorAll<HTMLButtonElement>('[data-tab]')) {
    t.addEventListener('click', () => {
      const value = t.dataset.tab;
      if (!value || !Object.hasOwn(TAB_LABELS, value)) return;
      if (tab !== value) showZeros = false;
      tab = value as Tab;
      render();
    });
  }
  for (const t of document.querySelectorAll<HTMLButtonElement>('[data-range]')) {
    t.addEventListener('click', () => {
      range = t.dataset.range === 'day' ? 'day' : 'month';
      render();
    });
  }

  zeroToggle.addEventListener('click', () => {
    if (!snap || !user) return;
    showZeros = !showZeros;
    render();
  });

  // ---- 編集シート ----
  const resetDelete = bindDangerButton(byId<HTMLButtonElement>('delete-btn'), async () => {
    if (!user) return;
    await deleteUser(user.id);
    sheet.close();
    opts.onDeleted();
  });

  byId('edit-btn').addEventListener('click', () => {
    if (!user) return;
    editName.value = user.name;
    for (const radio of editForm.querySelectorAll<HTMLInputElement>('input[name="edit-color"]')) {
      radio.checked = radio.value === user.color;
    }
    sheet.showModal();
  });
  sheet.addEventListener('close', resetDelete);
  editName.addEventListener('input', () => {
    byId<HTMLButtonElement>('save-btn').disabled = !editName.value.trim();
  });
  editForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = editName.value.trim();
    if (!name || !user) return;
    const color = editForm.querySelector<HTMLInputElement>('input[name="edit-color"]:checked')?.value;
    await updateUser(user.id, color ? { name, color } : { name });
    sheet.close();
  });

  // 開いたまま日付が変わった場合に備えて、画面に戻ったら今日・昨日を描き直す
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') render();
  });

  render();

  return {
    setUserId(next) {
      if (id !== next) showZeros = false;
      id = next;
      render();
    },
  };
}
