import { beforeEach, describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import {
  badgeText,
  getReadTopics,
  getSeen,
  isUnreadTopic,
  markSeen,
  markTopicRead,
  NOTICE_LIMIT,
  subscribeSeen,
} from '../../web/src/lib/notices';

// Node には localStorage がない（使えないときの控えで数える）ので、テストごとに別の uid を使う
let n = 0;
let uid = '';
beforeEach(() => {
  uid = `u${++n}`;
});

const topic = (id: string, at: number) => ({ id, lastPostedAt: Timestamp.fromMillis(at) });

describe('どこまで見たか', () => {
  it('覚えていなければ今から数え、そのあとは同じ値を返す', () => {
    expect(getSeen(uid, 'board', 1000)).toBe(1000);
    expect(getSeen(uid, 'board', 5000)).toBe(1000);
    expect(getSeen(uid, 'registrations', 3000)).toBe(3000);
  });

  it('見た日時は進むだけで、戻らない。進んだら知らせる', () => {
    getSeen(uid, 'board', 1000);
    let calls = 0;
    const unsubscribe = subscribeSeen(() => calls++);
    markSeen(uid, 'board', 2000);
    markSeen(uid, 'board', 1500);
    unsubscribe();
    expect(getSeen(uid, 'board')).toBe(2000);
    expect(calls).toBe(1);
  });
});

describe('掲示板の新着', () => {
  it('見たあとに書き込みがあり、まだ開いていない話題だけが新着', () => {
    expect(isUnreadTopic(topic('a', 2000), 1000, {})).toBe(true);
    expect(isUnreadTopic(topic('a', 900), 1000, {})).toBe(false);
    expect(isUnreadTopic(topic('a', 2000), 1000, { a: 2000 })).toBe(false);
    // 開いたあとに、また書き込みがあった
    expect(isUnreadTopic(topic('a', 3000), 1000, { a: 2000 })).toBe(true);
  });

  it('開いた話題を覚え、一覧を見た日時より前のものは捨てる', () => {
    getSeen(uid, 'board', 1000);
    markTopicRead(uid, 'a', 1500);
    markTopicRead(uid, 'b', 1600);
    markSeen(uid, 'board', 1550);
    markTopicRead(uid, 'c', 1700);
    expect(getReadTopics(uid)).toEqual({ b: 1600, c: 1700 });
  });
});

it('バッジの数は、上限まで読んだら「+」を付ける', () => {
  expect(badgeText(3)).toBe('3');
  expect(badgeText(NOTICE_LIMIT)).toBe(`${NOTICE_LIMIT}+`);
});
