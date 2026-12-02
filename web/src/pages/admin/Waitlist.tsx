// イベントのキャンセル待ち（管理者）。登録の古い順に並べ、空きがあれば繰り上げる。
// 自動では繰り上げない（急に参加が決まっても来られない人がいるので、必要なら本人に確かめてから繰り上げる）。
// 繰り上げた人には、毎時の Actions が「繰り上がりました」という受付のメールを送る
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { LoadError } from '@/components/Status';
import { isPermissionDenied } from '@/lib/errors';
import { eventKeys } from '@/lib/eventKeys';
import type { EventDoc } from '@/lib/events';
import { db } from '@/lib/firebase';
import { formatDateTime } from '@/lib/format';
import { listWaitlist, openSeats, promoteFromWaitlist, removeFromWaitlist, type WaitlistEntry } from '@/lib/waitlist';
import { adminEventsKey } from './adminEventsKey';

export function Waitlist({ event }: { event: EventDoc }) {
  const queryClient = useQueryClient();
  const key = [...adminEventsKey, event.id, 'waitlist'];
  const list = useQuery({ queryKey: key, queryFn: () => listWaitlist(db, event.id) });
  const [removing, setRemoving] = useState<string | null>(null);
  const refetch = async () => {
    setRemoving(null);
    await queryClient.invalidateQueries({ queryKey: adminEventsKey });
    await queryClient.invalidateQueries({ queryKey: eventKeys.all });
  };
  const promote = useMutation({ mutationFn: (e: WaitlistEntry) => promoteFromWaitlist(db, event.id, e), onSettled: refetch });
  const remove = useMutation({ mutationFn: (uid: string) => removeFromWaitlist(db, event.id, uid), onSettled: refetch });
  const busy = promote.isPending || remove.isPending;

  if (list.isPending) return null;
  if (list.isError) return <LoadError />;
  if (list.data.length === 0) return null;

  const seats = openSeats(event) ?? 0;
  const started = Date.now() >= event.startAt.toMillis();
  const error = promote.isError
    ? isPermissionDenied(promote.error)
      ? '繰り上げられませんでした。定員に空きがないか、開始日時を過ぎたか、その人がもうメンバーでない可能性があります。'
      : '繰り上げられませんでした。通信状況を確認して、もう一度お試しください。'
    : remove.isError
      ? 'キャンセル待ちから外せませんでした。通信状況を確認して、もう一度お試しください。'
      : null;

  return (
    <section className="card">
      <h2 className="card-title">キャンセル待ち（{list.data.length} 人）</h2>
      <p className="help">
        {started
          ? '開始日時を過ぎたので、繰り上げられません。'
          : seats > 0
            ? `空きが ${seats} 人分あります。登録の早い順に、繰り上げる人を選んでください。繰り上げた人には、申し込みを受け付けたメールが届きます。`
            : '空きはありません。キャンセルが出るか、定員を増やすと繰り上げられます。キャンセル待ちの人がいるあいだは、空きが出ても、ほかの人は申し込めません。'}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <ol className="registrants">
        {list.data.map((w) => (
          <li key={w.uid}>
            <div className="registrant-row">
              <div>
                <div>
                  {w.realName}
                  <span className="card-subtitle">（{w.nickname}）</span>
                </div>
                <div className="help">
                  {w.email}
                  {w.createdAt && ` ・ ${formatDateTime(w.createdAt.toDate())}`}
                </div>
              </div>
              {removing === w.uid ? (
                <div className="actions">
                  <button type="button" className="button-danger button-small" disabled={busy} onClick={() => remove.mutate(w.uid)}>
                    外す
                  </button>
                  <button type="button" className="button-secondary button-small" disabled={busy} onClick={() => setRemoving(null)}>
                    やめる
                  </button>
                </div>
              ) : (
                <div className="actions">
                  <button
                    type="button"
                    className="button-primary button-small"
                    disabled={busy || seats === 0 || started}
                    onClick={() => promote.mutate(w)}
                  >
                    繰り上げる
                  </button>
                  <button type="button" className="button-secondary button-small" disabled={busy} onClick={() => setRemoving(w.uid)}>
                    外す
                  </button>
                </div>
              )}
            </div>
            {w.comment && <p className="registrant-comment pre-wrap">{w.comment}</p>}
          </li>
        ))}
      </ol>
    </section>
  );
}
