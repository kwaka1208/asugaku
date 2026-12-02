// 参加者の一覧（events/{eventId}/attendees/{uid}）を、申込（registrations）にそろえる。毎時の Actions から実行する。
// ふだんは画面が申込・キャンセルと同じ書き込みで作り・消すので、ここで直すのは、ずれたものだけ：
// - この機能より前の申込（参加者の一覧がない）。コメントは写さない（そのころは「管理者だけが読める」と案内していたため）
// - 新しい uid への引き継ぎ（relinks）で、申込だけが新しい uid に移ったもの。元の uid の参加者を、コメントごと移す
// - 申込がないのに残っているもの（消す）、ニックネームが申込と違うもの（そろえる）
// 初めての回は、すべてのイベントをそろえる（group/notify の attendeesSyncedAt）。そのあとは、開始前のイベントだけを見る
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { NOTIFY_STATE_PATH } from './notify';

export interface SyncResult {
  created: number;
  moved: number;
  updated: number;
  deleted: number;
  /** すべてのイベントをそろえた（初めての回） */
  full: boolean;
}

export async function syncAttendees(db: Firestore, opts: { dryRun: boolean; now?: Date }): Promise<SyncResult> {
  const now = opts.now ?? new Date();
  const result: SyncResult = { created: 0, moved: 0, updated: 0, deleted: 0, full: false };
  // 取り込み中は触らない
  if ((await db.doc('group/import').get()).exists) return result;
  if (!(await db.doc('group/profile').get()).exists) return result;

  const stateRef = db.doc(NOTIFY_STATE_PATH);
  result.full = (await stateRef.get()).get('attendeesSyncedAt') == null;

  // 新しい uid → 元の uid
  const oldUidOf = new Map<string, string>();
  for (const r of (await db.collection('relinks').get()).docs) oldUidOf.set(r.id, r.get('oldUid'));

  const events = (await db.collection('events').get()).docs.filter(
    (e) => result.full || (e.get('startAt') as Timestamp).toMillis() > now.getTime(),
  );
  for (const event of events) {
    // 申込と参加者の一覧を同じトランザクションで読んで書く（その間の申込・キャンセルと食い違わないように）
    const counts = await db.runTransaction(async (t) => {
      const c = { created: 0, moved: 0, updated: 0, deleted: 0 };
      const regs = new Map((await t.get(event.ref.collection('registrations'))).docs.map((d) => [d.id, d]));
      const atts = new Map((await t.get(event.ref.collection('attendees'))).docs.map((d) => [d.id, d]));
      const write = opts.dryRun ? () => {} : (fn: () => void) => fn();

      for (const [uid, reg] of regs) {
        const nickname: string = reg.get('nickname');
        const att = atts.get(uid);
        if (att) {
          if (att.get('nickname') !== nickname) {
            write(() => t.update(att.ref, { nickname }));
            c.updated++;
          }
          continue;
        }
        const old = oldUidOf.get(uid);
        const from = old !== undefined && !regs.has(old) ? atts.get(old) : undefined;
        const comment = from?.get('comment');
        const data = {
          uid,
          nickname,
          createdAt: reg.get('createdAt') ?? FieldValue.serverTimestamp(),
          ...(typeof comment === 'string' && comment ? { comment } : {}),
        };
        write(() => t.set(event.ref.collection('attendees').doc(uid), data));
        // 元の uid の参加者は、下の「申込がない」で消す
        if (from) c.moved++;
        else c.created++;
      }
      for (const [uid, att] of atts) {
        if (regs.has(uid)) continue;
        write(() => t.delete(att.ref));
        // 移した分は、消した数に数えない
        const moved = [...oldUidOf].some(([newUid, oldUid]) => oldUid === uid && regs.has(newUid));
        if (!moved) c.deleted++;
      }
      return c;
    });
    result.created += counts.created;
    result.moved += counts.moved;
    result.updated += counts.updated;
    result.deleted += counts.deleted;
  }

  if (!opts.dryRun) await stateRef.set({ attendeesSyncedAt: Timestamp.fromDate(now) }, { merge: true });
  return result;
}
