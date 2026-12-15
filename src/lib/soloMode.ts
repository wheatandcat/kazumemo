/**
 * 1人用の UI で使うユーザー（端末ごとの表示設定なので localStorage に保存し、同期の対象にはしない）。
 * 未設定なら複数人用の UI。
 */

import type { Snapshot, User } from './repo';

const STORAGE_KEY = 'kazumemo:solo';

/** 1人用で選んだユーザーの id。複数人用なら null */
export function getSoloUserId(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

export function setSoloUserId(userId: string | null): void {
  try {
    if (userId === null) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, userId);
  } catch {
    // 保存できなくても画面内では切り替える
  }
}

/**
 * 1人用のユーザー。複数人用、または選んだユーザーが削除されていれば null。
 * 削除されていた場合は設定も消して複数人用に戻す。
 */
export function soloUser(s: Snapshot): User | null {
  const id = getSoloUserId();
  if (id === null) return null;
  const user = s.users.find((u) => u.id === id);
  if (user) return user;
  setSoloUserId(null);
  return null;
}
