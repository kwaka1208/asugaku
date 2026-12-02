import { describe, expect, it } from 'vitest';
import { NOTIFY_STALE_HOURS, notifyActionsUrl, notifyStaleHours } from '../../web/src/lib/notifyHealth';

const HOUR = 60 * 60 * 1000;

describe('Notify が動いているか', () => {
  const now = new Date('2026-12-02T12:00:00Z');

  it('最近動いていれば、知らせない', () => {
    expect(notifyStaleHours(new Date(now.getTime() - 2 * HOUR), now)).toBeNull();
    expect(notifyStaleHours(new Date(now.getTime() - NOTIFY_STALE_HOURS * HOUR), now)).toBeNull();
  });

  it('しばらく動いていなければ、何時間動いていないかを返す', () => {
    expect(notifyStaleHours(new Date(now.getTime() - 30.5 * HOUR), now)).toBe(30);
  });

  it('一度も動いた記録がなければ Infinity', () => {
    expect(notifyStaleHours(null, now)).toBe(Infinity);
  });
});

describe('Actions の画面の URL', () => {
  it('owner/name から作る', () => {
    expect(notifyActionsUrl('kwaka1208/asugaku')).toBe('https://github.com/kwaka1208/asugaku/actions/workflows/notify.yml');
  });

  it('わからないときや、形がおかしいときは null', () => {
    expect(notifyActionsUrl(undefined)).toBeNull();
    expect(notifyActionsUrl('')).toBeNull();
    expect(notifyActionsUrl('a/b/c')).toBeNull();
  });
});
