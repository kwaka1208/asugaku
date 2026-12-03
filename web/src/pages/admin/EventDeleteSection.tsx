// イベントの作成・編集：イベントの削除
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import {
deleteEvent,type EventDoc
} from '@/lib/events';
import { db } from '@/lib/firebase';
import { adminEventsKey } from './adminEventsKey';

export function DeleteSection({ event }: { event: EventDoc }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const remove = useMutation({
    mutationFn: () => deleteEvent(db, event.id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminEventsKey });
      navigate('/admin/events');
    },
  });

  if (event.registrationCount > 0) {
    return (
      <section className="card">
        <h2 className="card-title">イベントの削除</h2>
        <p>
          申込があるイベントは削除できません。取りやめるときは、「中止にする」にチェックを入れて保存してください（申込者にメールで知らせられます）。
        </p>
      </section>
    );
  }

  return (
    <section className="card">
      <h2 className="card-title">イベントの削除</h2>
      {remove.isError && (
        <p className="error" role="alert">
          削除できませんでした。申込が入った可能性があります。再読み込みしてください。
        </p>
      )}
      {confirming ? (
        <div className="confirm" role="group" aria-label="削除の確認">
          <p>「{event.title}」を削除します。元には戻せません。よろしいですか？</p>
          <div className="actions">
            <button type="button" className="button-danger" disabled={remove.isPending} onClick={() => remove.mutate()}>
              削除する
            </button>
            <button type="button" className="button-secondary" disabled={remove.isPending} onClick={() => setConfirming(false)}>
              やめる
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="button-secondary is-destructive" onClick={() => setConfirming(true)}>
          このイベントを削除する
        </button>
      )}
    </section>
  );
}
