import { getSetting, setSetting } from './settingsRepo';
import type { AccountPreset } from '../../shared/types';

const PRESETS_KEY = 'account_presets';

export function listPresets(): AccountPreset[] {
  try {
    const parsed = JSON.parse(getSetting(PRESETS_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function savePresets(presets: AccountPreset[]): void {
  setSetting(PRESETS_KEY, JSON.stringify(presets));
}
