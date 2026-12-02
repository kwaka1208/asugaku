// イベントの申込者の一覧（管理者）。申込日時の古い順に並べる。
// 申込者ごとに、出欠（出席・欠席）を付けられる。押した方をもう一度押すと、未確認に戻す。
// あわせて、イベントで名前を決めた欄（既定は「集金」。同意書や資料の受け取りなどにも使える）の印を付けられる
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { LoadError } from '@/components/Status';
import { setAttendance, setPaid, type Attendance } from '@/lib/attendance';
import { db } from '@/lib/firebase';
import { formatDateTime } from '@/lib/format';
import { useHealAttendees } from '@/components/useHealAttendees';
import { eventKeys } from '@/lib/eventKeys';
import { listAttendees, listRegistrations, type Registration } from '@/lib/registrations';
import { adminEventsKey } from './adminEventsKey';

/** 出欠の集計（AttendancePage）のキャッシュのキー。出欠を付けたら読み直す */
export const attendanceKey = ['admin', 'attendance'] as const;

export function Registrants({ eventId, checkLabel }: { eventId: string; checkLabel: string }) {
  const key = [...adminEventsKey, eventId, 'registrations'];
  const regs = useQuery({ queryKey: key, queryFn: () => listRegistrations(db, eventId) });
  // メンバーに見せる参加者の一覧に、抜けている人がいれば足す
  const attendees = useQuery({ queryKey: eventKeys.attendees(eventId), queryFn: () => listAttendees(db, eventId) });
  useHealAttendees(eventId, regs.data, attendees.data);

  if (regs.isPending) return <section className="card" aria-busy="true"><div className="skeleton" style={{ height: 60 }} /></section>;
  if (regs.isError) return <LoadError />;

  const attended = regs.data.filter((r) => r.attended === true).length;
  const absent = regs.data.filter((r) => r.attended === false).length;
  const checked = regs.data.filter((r) => r.paid === true).length;

  return (
    <section className="card">
      <h2 className="card-title">申込者（{regs.data.length} 人）</h2>
      {regs.data.length === 0 ? (
        <p>まだ申込はありません。</p>
      ) : (
        <>
          <p className="help">
            出欠：出席 {attended} 人・欠席 {absent} 人・未確認 {regs.data.length - attended - absent} 人。
            押した方をもう一度押すと、未確認に戻ります。集計は <Link to="/admin/attendance">出席状況</Link> で見られます。
          </p>
          <p className="help">
            {checkLabel}：済み {checked} 人・まだ {regs.data.length - checked} 人。欄の名前は、下の「イベントの内容」の「印を付ける欄の名前」で変えられます（使わないイベントでは、押さなくてかまいません）。
          </p>
          <ol className="registrants">
            {regs.data.map((r) => (
              <li key={r.uid}>
                <div className="registrant-row">
                  <div>
                    <div>
                      {r.realName}
                      <span className="card-subtitle">（{r.nickname}）</span>
                      {r.fromWaitlist && <span className="badge">繰り上げ</span>}
                    </div>
                    <div className="help">
                      {r.email}
                      {r.createdAt && ` ・ ${formatDateTime(r.createdAt.toDate())}`}
                    </div>
                  </div>
                  <div className="actions">
                    <AttendanceToggle eventId={eventId} registration={r} queryKey={key} />
                    <CheckToggle eventId={eventId} registration={r} label={checkLabel} queryKey={key} />
                  </div>
                </div>
                {r.comment && <p className="registrant-comment pre-wrap">{r.comment}</p>}
              </li>
            ))}
          </ol>
        </>
      )}
      {regs.data.length > 0 && (
        <div className="actions">
          <Link to={`/admin/mails/new?event=${eventId}`} className="button-secondary">
            申込者にメールを送る
          </Link>
          <Link to={`/admin/events/${eventId}/roster`} className="button-secondary">
            名簿を印刷する・CSV で保存する
          </Link>
        </div>
      )}
    </section>
  );
}

function AttendanceToggle({
  eventId,
  registration,
  queryKey,
}: {
  eventId: string;
  registration: Registration;
  queryKey: unknown[];
}) {
  const queryClient = useQueryClient();
  const current: Attendance = registration.attended ?? null;
  const update = useMutation({
    mutationFn: (next: Attendance) => setAttendance(db, eventId, registration.uid, next),
    // すぐに表示を変え、失敗したら読み直して元に戻す
    onMutate: (next) => {
      queryClient.setQueryData<Registration[]>(queryKey, (list) =>
        list?.map((r) => {
          if (r.uid !== registration.uid) return r;
          const { attended: _, ...rest } = r;
          return next === null ? rest : { ...rest, attended: next };
        }),
      );
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey });
      await queryClient.invalidateQueries({ queryKey: attendanceKey });
    },
  });
  const choose = (value: boolean) => update.mutate(current === value ? null : value);

  return (
    <div className="attendance">
      <div className="segmented segmented-small" role="group" aria-label={`${registration.realName}さんの出欠`}>
        <button type="button" aria-pressed={current === true} disabled={update.isPending} onClick={() => choose(true)}>
          出席
        </button>
        <button type="button" aria-pressed={current === false} disabled={update.isPending} onClick={() => choose(false)}>
          欠席
        </button>
      </div>
      {update.isError && (
        <span className="error" role="alert">
          保存できませんでした
        </span>
      )}
    </div>
  );
}

/** イベントで名前を決めた欄（既定は「集金」）の印。押すたびに、付けたり外したりする */
function CheckToggle({
  eventId,
  registration,
  label,
  queryKey,
}: {
  eventId: string;
  registration: Registration;
  label: string;
  queryKey: unknown[];
}) {
  const queryClient = useQueryClient();
  const paid = registration.paid === true;
  const update = useMutation({
    mutationFn: (next: boolean) => setPaid(db, eventId, registration.uid, next),
    onMutate: (next) => {
      queryClient.setQueryData<Registration[]>(queryKey, (list) =>
        list?.map((r) => {
          if (r.uid !== registration.uid) return r;
          const { paid: _, ...rest } = r;
          return next ? { ...rest, paid: true } : rest;
        }),
      );
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey });
    },
  });
  return (
    <div className="attendance">
      <button
        type="button"
        className="button-secondary button-small"
        aria-pressed={paid}
        aria-label={`${registration.realName}さんの${label}`}
        disabled={update.isPending}
        onClick={() => update.mutate(!paid)}
      >
        {paid ? `✓ ${label}` : label}
      </button>
      {update.isError && (
        <span className="error" role="alert">
          保存できませんでした
        </span>
      )}
    </div>
  );
}
