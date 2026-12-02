// 新着の知らせを読むフック（web/src/lib/notices.ts）。メニューのバッジと、一覧の「新着」の印に使う
import { useQuery } from '@tanstack/react-query';
import { useMemo, useSyncExternalStore } from 'react';
import { db } from '@/lib/firebase';
import { isAdminRole, type Member } from '@/lib/membership';
import {
  countApplications,
  getReadTopicsRaw,
  getSeen,
  isUnreadTopic,
  listNewRegistrations,
  listUpdatedTopics,
  NOTICE_REFETCH_MS,
  parseReadTopics,
  subscribeSeen,
  type SeenKind,
} from '@/lib/notices';
import type { TopicDoc } from '@/lib/board';

/** ログアウトのときに ['notices'] ごと消す（SessionProvider） */
export const noticeKeys = {
  all: ['notices'] as const,
  applications: ['notices', 'applications'] as const,
  registrations: (since: number) => ['notices', 'registrations', since] as const,
  board: (since: number) => ['notices', 'board', since] as const,
};

/** 画面を開いているあいだは、ときどき読み直す。ほかのタブから戻ったときにも読み直す */
const polling = { refetchInterval: NOTICE_REFETCH_MS, refetchOnWindowFocus: true, staleTime: 60_000 } as const;

/** 最後に見た日時（ミリ秒）。markSeen で進むと、描き直す */
export function useSeen(uid: string, kind: SeenKind): number {
  return useSyncExternalStore(subscribeSeen, () => getSeen(uid, kind));
}

/** 開いて読んだ話題 */
export function useReadTopics(uid: string): Record<string, number> {
  const raw = useSyncExternalStore(subscribeSeen, () => getReadTopicsRaw(uid));
  return useMemo(() => parseReadTopics(raw), [raw]);
}

/** 新着として数える話題か。自分が立てて、まだ返信のない話題は数えない */
export function isNewTopic(topic: TopicDoc, me: string, since: number, readTopics: Record<string, number>): boolean {
  if (topic.uid === me && topic.lastReplyId === null) return false;
  return isUnreadTopic(topic, since, readTopics);
}

export interface Notices {
  board: number;
  applications: number;
  registrations: number;
}

/** メニューのバッジに出す数。メンバーでなければ、すべて 0 */
export function useNotices(member: Member | null, boardEnabled: boolean): Notices {
  const uid = member?.uid ?? '';
  const isAdmin = !!member && isAdminRole(member.role);
  const boardSeen = useSeen(uid, 'board');
  const registrationsSeen = useSeen(uid, 'registrations');
  const readTopics = useReadTopics(uid);

  const topics = useQuery({
    queryKey: noticeKeys.board(boardSeen),
    queryFn: () => listUpdatedTopics(db, boardSeen),
    enabled: !!member && boardEnabled,
    ...polling,
  });
  const applications = useQuery({
    queryKey: noticeKeys.applications,
    queryFn: () => countApplications(db),
    enabled: isAdmin,
    ...polling,
  });
  const registrations = useQuery({
    queryKey: noticeKeys.registrations(registrationsSeen),
    queryFn: () => listNewRegistrations(db, registrationsSeen),
    enabled: isAdmin,
    ...polling,
  });

  return {
    board: (member && boardEnabled && topics.data?.filter((t) => isNewTopic(t, uid, boardSeen, readTopics)).length) || 0,
    applications: (isAdmin && applications.data) || 0,
    registrations: (isAdmin && registrations.data?.filter((r) => r.uid !== uid).length) || 0,
  };
}
