// Notify（毎時の Actions）が動いているかを、管理者の画面で確かめる。
// Notify は動くたびに group/heartbeat に日時を書く。GitHub は、公開リポジトリで 60 日間コミットがないと定期実行を止める（60 日ルール）。
// 止まるとメールが届かなくなるが、サイトの画面からは気づけないので、しばらく動いていなければ管理者に知らせる
import { doc, getDoc, type Firestore } from 'firebase/firestore';

/** この時間より長く動いていなければ、止まっているかもしれないと知らせる。GitHub は混むと数時間遅らせることがあるので、長めにとる */
export const NOTIFY_STALE_HOURS = 12;

/** Notify が最後に動いた日時。まだ一度も動いていなければ null */
export async function getNotifyRanAt(db: Firestore): Promise<Date | null> {
  const snap = await getDoc(doc(db, 'group', 'heartbeat'));
  const at = snap.get('ranAt');
  return at ? (at.toDate() as Date) : null;
}

/** 止まっているかもしれないなら、最後に動いてからの時間（時）。動いていれば null。まだ一度も動いていなければ Infinity */
export function notifyStaleHours(ranAt: Date | null, now: Date): number | null {
  if (ranAt === null) return Infinity;
  const hours = (now.getTime() - ranAt.getTime()) / (60 * 60 * 1000);
  return hours > NOTIFY_STALE_HOURS ? Math.floor(hours) : null;
}

/** Notify の Actions の画面の URL。リポジトリがわからない（手元で動かしている）ときは null */
export function notifyActionsUrl(repository: string | undefined): string | null {
  if (!repository || !/^[\w.-]+\/[\w.-]+$/.test(repository)) return null;
  return `https://github.com/${repository}/actions/workflows/notify.yml`;
}
