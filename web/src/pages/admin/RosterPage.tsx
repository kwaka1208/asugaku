// イベントの名簿（管理者、/admin/events/:id/roster）。当日の受付で使うため、印刷しやすい表にする。
// 印刷するときは、ヘッダー・フッター・ボタンを隠す（styles.css の @media print）。CSV でも保存できる
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { Loading, LoadError } from '@/components/Status';
import { downloadText } from '@/lib/download';
import { checkLabelOf, getEvent } from '@/lib/events';
import { db } from '@/lib/firebase';
import { formatEventDate } from '@/lib/format';
import { listRegistrations } from '@/lib/registrations';
import { rosterCsv, rosterFileName } from '@/lib/roster';
import { adminEventsKey } from './adminEventsKey';

export function RosterPage() {
  const { id = '' } = useParams();
  const event = useQuery({ queryKey: [...adminEventsKey, id], queryFn: () => getEvent(db, id) });
  const regs = useQuery({
    queryKey: [...adminEventsKey, id, 'registrations'],
    queryFn: () => listRegistrations(db, id),
  });

  if (event.isPending || regs.isPending) return <Loading />;
  if (event.isError || regs.isError) return <LoadError />;
  if (!event.data) {
    return (
      <main className="main">
        <section className="card">
          <h1 className="card-title">イベントが見つかりません</h1>
          <Link to="/admin/events" className="button-secondary">
            イベント管理へ戻る
          </Link>
        </section>
      </main>
    );
  }
  const e = event.data;
  const checkLabel = checkLabelOf(e);

  return (
    <main className="main roster-page">
      <p className="back no-print">
        <Link to={`/admin/events/${id}`}>← イベントの編集</Link>
      </p>
      <h1>名簿：{e.title}</h1>
      <p className="roster-meta">
        {formatEventDate(e.startAt.toDate(), e.endAt.toDate())} ・ {e.venue} ・ 申込 {regs.data.length} 人
      </p>
      <div className="actions no-print">
        <button type="button" className="button-primary" onClick={() => window.print()} disabled={regs.data.length === 0}>
          印刷する
        </button>
        <button
          type="button"
          className="button-secondary"
          disabled={regs.data.length === 0}
          onClick={() => downloadText(rosterCsv(regs.data, checkLabel), rosterFileName(id), 'text/csv;charset=utf-8')}
        >
          CSV で保存する
        </button>
      </div>
      <p className="help no-print">
        名簿には、本名・ニックネーム・コメントと、受付と「{checkLabel}」で印を付ける欄が出ます（メールアドレスは CSV だけに入ります）。
        個人情報が入っているので、使い終わったら処分してください。
      </p>
      {regs.data.length === 0 ? (
        <p>まだ申込はありません。</p>
      ) : (
        <table className="roster">
          <thead>
            <tr>
              <th scope="col">番号</th>
              <th scope="col">名前</th>
              <th scope="col">ニックネーム</th>
              <th scope="col">コメント</th>
              <th scope="col">受付</th>
              <th scope="col">{checkLabel}</th>
            </tr>
          </thead>
          <tbody>
            {regs.data.map((r, i) => (
              <tr key={r.uid}>
                <td>{i + 1}</td>
                <td>{r.realName}</td>
                <td>{r.nickname}</td>
                <td className="pre-wrap">{r.comment ?? ''}</td>
                <td className="roster-check" aria-label="受付の欄">
                  {r.attended === true ? '出席' : r.attended === false ? '欠席' : ''}
                </td>
                <td className="roster-check" aria-label={`${checkLabel}の欄`}>
                  {r.paid ? '済み' : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
