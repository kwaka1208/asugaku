// イベントの詳細：申込とキャンセル、キャンセル待ち
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { LoadError } from '@/components/Status';
import { TextField } from '@/components/TextField';
import { isPermissionDenied } from '@/lib/errors';
import { eventKeys } from '@/lib/eventKeys';
import { type EventDoc } from '@/lib/events';
import { db } from '@/lib/firebase';
import { formatDateTime } from '@/lib/format';
import { type Member } from '@/lib/membership';
import { LIMITS } from '@/lib/limits';
import {
cancelRegistration,register,
registrationStatus
} from '@/lib/registrations';
import { getMyWaitlistEntry, joinWaitlist, leaveWaitlist } from '@/lib/waitlist';
import { adminEventsKey } from '@/pages/admin/adminEventsKey';

export interface RegistrationPanelProps {
  event: EventDoc;
  status: ReturnType<typeof registrationStatus>;
  me: Member;
  /** 申し込んだときに書いたコメント */
  comment?: string;
  /** 申し込んでいるか */
  registered: boolean;
}

export function RegistrationPanel({ event, status, me, comment, registered }: RegistrationPanelProps) {
  const queryClient = useQueryClient();
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [draft, setDraft] = useState('');
  // 成功しても失敗しても読み直す（ほかの人の申込で、定員や申込数が変わっていることがあるため）
  const refetch = async () => {
    await queryClient.invalidateQueries({ queryKey: eventKeys.all });
    await queryClient.invalidateQueries({ queryKey: adminEventsKey });
  };
  const apply = useMutation({ mutationFn: () => register(db, event.id, me, draft), onSettled: refetch });
  const cancel = useMutation({
    mutationFn: () => cancelRegistration(db, event.id, me.uid),
    onSettled: async () => {
      setConfirmingCancel(false);
      await refetch();
    },
  });
  const busy = apply.isPending || cancel.isPending;
  const startText = formatDateTime(event.startAt.toDate());

  const errorMessage = apply.isError
    ? isPermissionDenied(apply.error)
      ? '申し込めませんでした。定員に達したか、締切を過ぎた可能性があります。'
      : '申し込めませんでした。通信状況を確認して、もう一度お試しください。'
    : cancel.isError
      ? isPermissionDenied(cancel.error)
        ? 'キャンセルできませんでした。開始日時を過ぎた可能性があります。'
        : 'キャンセルできませんでした。通信状況を確認して、もう一度お試しください。'
      : null;

  return (
    <section className="card" aria-label="申込">
      {errorMessage && (
        <p className="error" role="alert">
          {errorMessage}
        </p>
      )}
      {status === 'open' && (
        <>
          <TextField
            label="コメント"
            value={draft}
            onChange={setDraft}
            maxLength={LIMITS.registrationComment}
            disabled={busy}
            multiline
            rows={3}
            help={`ひとことや、連絡があれば書いてください（任意。${LIMITS.registrationComment} 文字まで）。コメントは参加者の一覧に出て、メンバー全員が見られます。アレルギーや持病など、健康のことは書かずに、メニューの「問い合わせ」から管理者に伝えてください。`}
          />
          <button type="button" className="button-primary" disabled={busy} onClick={() => apply.mutate()}>
            申し込む
          </button>
        </>
      )}
      {status === 'registered' &&
        (confirmingCancel ? (
          <div className="confirm" role="group" aria-label="キャンセルの確認">
            <p>このイベントへの申し込みをキャンセルします。よろしいですか？</p>
            <div className="actions">
              <button type="button" className="button-danger" disabled={busy} onClick={() => cancel.mutate()}>
                キャンセルする
              </button>
              <button type="button" className="button-secondary" disabled={busy} onClick={() => setConfirmingCancel(false)}>
                やめる
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="done">申し込み済みです。</p>
            {comment && <MyComment comment={comment} />}
            <p className="help">キャンセルできるのは、開始日時（{startText}）までです。</p>
            <button type="button" className="button-secondary" disabled={busy} onClick={() => setConfirmingCancel(true)}>
              申し込みをキャンセルする
            </button>
          </>
        ))}
      {status === 'registered-started' && (
        <>
          <p className="done">申し込み済みです。</p>
          {comment && <MyComment comment={comment} />}
        </>
      )}
      {status === 'full' && <WaitlistPanel event={event} me={me} onChanged={refetch} />}
      {status === 'closed' && <p>申し込みは締め切りました。</p>}
      {status === 'ended' && <p>このイベントは終了しました。</p>}
      {status === 'draft' && <p>下書きのため、申し込めません。管理者だけが見られます。</p>}
      {status === 'cancelled' && (
        <>
          <p>このイベントは中止になったため、申し込めません。</p>
          {registered && <p className="help">申し込んでいた方の、キャンセルの手続きは要りません。</p>}
        </>
      )}
    </section>
  );
}

/**
 * 満員のときのキャンセル待ち。登録すると、空きが出たときに管理者が古い順に繰り上げる。
 * 繰り上がると、申し込み済みになり、受付のメールが届く
 */
export function WaitlistPanel({ event, me, onChanged }: { event: EventDoc; me: Member; onChanged: () => Promise<void> }) {
  const queryClient = useQueryClient();
  const key = ['waitlist', event.id, me.uid];
  const entry = useQuery({ queryKey: key, queryFn: () => getMyWaitlistEntry(db, event.id, me.uid) });
  const [confirming, setConfirming] = useState(false);
  const settled = async () => {
    setConfirming(false);
    await queryClient.invalidateQueries({ queryKey: key });
    await onChanged();
  };
  const join = useMutation({ mutationFn: () => joinWaitlist(db, event.id, me), onSettled: settled });
  const leave = useMutation({ mutationFn: () => leaveWaitlist(db, event.id, me.uid), onSettled: settled });
  const busy = join.isPending || leave.isPending;

  if (entry.isPending) return <p className="help">読み込み中…</p>;
  if (entry.isError) return <LoadError />;

  const error = join.isError
    ? isPermissionDenied(join.error)
      ? 'キャンセル待ちに登録できませんでした。締切を過ぎたか、空きが出て申し込めるようになった可能性があります。再読み込みしてください。'
      : 'キャンセル待ちに登録できませんでした。通信状況を確認して、もう一度お試しください。'
    : leave.isError
      ? 'キャンセル待ちを取り消せませんでした。通信状況を確認して、もう一度お試しください。'
      : null;

  return (
    <div className="stack">
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {entry.data ? (
        confirming ? (
          <div className="confirm" role="group" aria-label="取り消しの確認">
            <p>キャンセル待ちを取り消します。よろしいですか？</p>
            <div className="actions">
              <button type="button" className="button-danger" disabled={busy} onClick={() => leave.mutate()}>
                取り消す
              </button>
              <button type="button" className="button-secondary" disabled={busy} onClick={() => setConfirming(false)}>
                やめる
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="done">キャンセル待ちに登録しています。</p>
            <p className="help">
              空きが出たら、管理者が登録の早い順に繰り上げます。繰り上がると申し込み済みになり、メールでお知らせします。
            </p>
            <button type="button" className="button-secondary" disabled={busy} onClick={() => setConfirming(true)}>
              キャンセル待ちを取り消す
            </button>
          </>
        )
      ) : (
        <>
          <p>定員に達したため、申し込みを締め切りました。</p>
          <p className="help">
            キャンセル待ちに登録すると、空きが出たときに、管理者が登録の早い順に繰り上げます。繰り上がったら、メールでお知らせします。
          </p>
          <button type="button" className="button-primary" disabled={busy} onClick={() => join.mutate()}>
            キャンセル待ちに登録する
          </button>
        </>
      )}
    </div>
  );
}

/** 申し込んだときに書いたコメント（本人に見せる） */
export function MyComment({ comment }: { comment: string }) {
  return (
    <dl className="summary">
      <dt>コメント</dt>
      <dd className="pre-wrap">{comment}</dd>
    </dl>
  );
}
