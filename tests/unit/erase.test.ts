import { describe, expect, it } from 'vitest';
import { formerPeople, isErased } from '../../web/src/lib/erase';
import { privacyTemplate } from '../../web/src/lib/privacy';

const rec = (uid: string, extra: Partial<{ realName: string; email: string }> = {}) => ({
  uid,
  realName: `${uid} 本名`,
  nickname: uid,
  email: `${uid}@example.com`,
  ...extra,
});

describe('もうメンバーでない人', () => {
  it('今のメンバーと、匿名にした申込は数えない', () => {
    const people = formerPeople(
      [rec('alice'), rec('bob'), rec('bob'), rec('carol', { email: '' })],
      [rec('bob'), rec('dave'), rec('alice')],
      new Set(['alice']),
    );
    expect(people).toEqual([
      { uid: 'bob', realName: 'bob 本名', nickname: 'bob', email: 'bob@example.com', registrations: 2, inquiries: 1 },
      { uid: 'dave', realName: 'dave 本名', nickname: 'dave', email: 'dave@example.com', registrations: 0, inquiries: 1 },
    ]);
  });

  it('記録がなければ空', () => {
    expect(formerPeople([], [], new Set())).toEqual([]);
  });

  it('メールアドレスが空なら匿名にした申込', () => {
    expect(isErased({ email: '' })).toBe(true);
    expect(isErased({ email: 'a@example.com' })).toBe(false);
  });
});

describe('個人情報の扱いのひな形', () => {
  it('グループ名が入り、埋める箇所は【】で示す', () => {
    const text = privacyTemplate('プログラミング教室');
    expect(text).toContain('プログラミング教室');
    expect(text).toMatch(/【.+】/);
    for (const h of ['集める情報', '使う目的', '保存する期間', '問い合わせ']) expect(text).toContain(h);
  });
});
