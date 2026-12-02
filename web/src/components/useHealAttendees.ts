// 参加者の一覧を、画面を開いたときに申込にそろえる（一覧にない人を足し、コメントの違いを直す）。
// 毎時の Actions もそろえるが、GitHub の都合で何時間も動かないことがあるので、画面でも足す
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { eventKeys } from '@/lib/eventKeys';
import { db } from '@/lib/firebase';
import { addMissingAttendees, type Attendee, type Registration } from '@/lib/registrations';

export function useHealAttendees(
  eventId: string,
  registrations: Pick<Registration, 'uid' | 'nickname' | 'createdAt' | 'comment'>[] | undefined,
  attendees: Attendee[] | undefined,
) {
  const queryClient = useQueryClient();
  const tried = useRef(false);
  useEffect(() => {
    if (tried.current || !registrations || !attendees) return;
    const have = new Map(attendees.map((a) => [a.uid, a]));
    const inSync = registrations.every((r) => have.has(r.uid) && (have.get(r.uid)!.comment ?? '') === (r.comment ?? ''));
    if (inSync) return;
    tried.current = true;
    // そろえられなくても（権限がない、通信が切れたなど）画面の操作には関わらないので、何も出さない
    addMissingAttendees(db, eventId, registrations, have)
      .then((n) => (n > 0 ? queryClient.invalidateQueries({ queryKey: eventKeys.attendees(eventId) }) : undefined))
      .catch(() => {});
  }, [eventId, registrations, attendees, queryClient]);
}
