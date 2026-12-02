import { describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import { badgeText, isUnreadTopic, NOTICE_LIMIT, parseNoticeState } from '../../web/src/lib/notices';

const topic = (id: string, at: number) => ({ id, lastPostedAt: Timestamp.fromMillis(at) });

describe('どこまで見たか', () => {
  it('notices の中身を、ミリ秒の日時にして読む', () => {
    const state = parseNoticeState({
      boardSeenAt: Timestamp.fromMillis(1000),
      registrationsSeenAt: Timestamp.fromMillis(2000),
      readTopics: { a: Timestamp.fromMillis(3000), broken: 'x' },
    });
    expect(state).toEqual({ board: 1000, registrations: 2000, readTopics: { a: 3000 } });
  });

  it('足りない項目は、今から数える', () => {
    expect(parseNoticeState({}, 5000)).toEqual({ board: 5000, registrations: 5000, readTopics: {} });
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
});

it('バッジの数は、上限まで読んだら「+」を付ける', () => {
  expect(badgeText(3)).toBe('3');
  expect(badgeText(NOTICE_LIMIT)).toBe(`${NOTICE_LIMIT}+`);
});
