import { useCallback, useEffect, useState } from 'react';
import type { AccountPreset } from '../../../shared/types';

const LAST_KEY = 'puffin.lastAccountPresetId';

export function getLastPresetId(): string | null {
  return localStorage.getItem(LAST_KEY);
}

export function rememberPreset(id: string): void {
  localStorage.setItem(LAST_KEY, id);
}

/** 讀帳號組合清單；其他頁面改了會透過事件同步 */
export function useAccountPresets(): [AccountPreset[], () => Promise<void>] {
  const [presets, setPresets] = useState<AccountPreset[]>([]);
  const reload = useCallback(async () => {
    setPresets(await window.puffin.accounts.listPresets());
  }, []);
  useEffect(() => {
    reload().catch(() => {});
    const onChange = () => reload().catch(() => {});
    window.addEventListener('puffin:presets-changed', onChange);
    return () => window.removeEventListener('puffin:presets-changed', onChange);
  }, [reload]);
  return [presets, reload];
}

export async function savePresets(list: AccountPreset[]): Promise<void> {
  await window.puffin.accounts.savePresets(list);
  window.dispatchEvent(new Event('puffin:presets-changed'));
}
