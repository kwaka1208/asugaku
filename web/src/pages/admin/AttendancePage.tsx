// 出席状況（管理者）。開始日時を過ぎたイベントの出欠を、メンバーごと・イベントごとに集計して表にする。
// 期間で絞り込め、集計を CSV（メンバーごと、イベントごと、出欠の一覧）でダウンロードできる
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Loading, LoadError } from '@/components/Status';
import {
  csvFileName,
  detailsCsv,
  eventsCsv,
  formatRate,
  listAllRegistrations,
  membersCsv,
  summarize,
} from '@/lib/attendance';
import { listAllEvents } from '@/lib/events';
import { db } from '@/lib/firebase';
import { formatEventDate } from '@/lib/format';
import { listMembers } from '@/lib/membership';
import { adminEventsKey } from './adminEventsKey';
import { membersKey } from './adminKeys';
import { attendanceKey } from './Registrants';

const PERIODS = [
  { value: 'all', label: 'すべて', months: null },
  { value: '3m', label: '直近 3 か月', months: 3 },
  { value: '6m', label: '直近 6 か月', months: 6 },
  { value: '1y', label: '直近 1 年', months: 12 },
] as const;
type Period = (typeof PERIODS)[number]['value'];

function sinceOf(period: Period, now: Date): Date | null {
  const months = PERIODS.find((p) => p.value === period)?.months ?? null;
  if (months === null) return null;
  const d = new Date(now);
  d.setMonth(d.getMonth() - months);
  return d;
}

function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function AttendancePage() {
  const events = useQuery({ queryKey: adminEventsKey, queryFn: () => listAllEvents(db) });
  const members = useQuery({ queryKey: membersKey, queryFn: () => listMembers(db) });
  const records = useQuery({ queryKey: attendanceKey, queryFn: () => listAllRegistrations(db) });
  const [period, setPeriod] = useState<Period>('all');

  const summary = useMemo(() => {
    if (!events.data || !members.data || !records.data) return null;
    const now = new Date();
    return summarize(events.data, records.data, members.data, now, sinceOf(period, now));
  }, [events.data, members.data, records.data, period]);

  if (events.isPending || members.isPending || records.isPending) return <Loading />;
  if (events.isError || members.isError || records.isError || !summary) return <LoadError />;

  const now = new Date();
  const total = summary.events.reduce(
    (c, e) => ({ attended: c.attended + e.attended, absent: c.absent + e.absent, unchecked: c.unchecked + e.unchecked, registered: c.registered + e.registered }),
    { attended: 0, absent: 0, unchecked: 0, registered: 0 },
  );

  return (
    <main className="main">
      <h1>出席状況</h1>
      <p className="help">
        開始日時を過ぎたイベントの出欠を集計します。出欠は、<Link to="/admin/events">イベント管理</Link>{' '}
        でイベントを開き、申込者の一覧で付けます。出席率は、出席 ÷（出席＋欠席）です（未確認は数えません）。
      </p>

      <section className="card stack">
        <div className="field">
          <label className="label" htmlFor="attendance-period">
            期間
          </label>
          <select id="attendance-period" className="input input-short" value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
            {PERIODS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        <p>
          イベント {summary.events.length} 件・申込 {total.registered} 件（出席 {total.attended}・欠席 {total.absent}・未確認{' '}
          {total.unchecked}）・出席率 {formatRate(total)}
        </p>
        <div className="actions">
          <button type="button" className="button-secondary" onClick={() => download(membersCsv(summary), csvFileName('members', now))}>
            メンバーごとの CSV
          </button>
          <button type="button" className="button-secondary" onClick={() => download(eventsCsv(summary), csvFileName('events', now))}>
            イベントごとの CSV
          </button>
          <button type="button" className="button-secondary" onClick={() => download(detailsCsv(summary), csvFileName('details', now))}>
            出欠の一覧の CSV
          </button>
        </div>
        <p className="help">CSV は Excel やスプレッドシートで開けます。「出欠の一覧」は、申込 1 件を 1 行にしたものです。</p>
      </section>

      <section className="stack">
        <h2 className="list-heading">メンバーごと</h2>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">名前</th>
                <th scope="col">申込</th>
                <th scope="col">出席</th>
                <th scope="col">欠席</th>
                <th scope="col">未確認</th>
                <th scope="col">出席率</th>
              </tr>
            </thead>
            <tbody>
              {summary.members.map((m) => (
                <tr key={m.uid}>
                  <th scope="row">
                    {m.former ? (
                      m.realName
                    ) : (
                      <Link to={`/admin/members/${m.uid}`}>{m.realName}</Link>
                    )}
                    <span className="card-subtitle">（{m.nickname}）</span>
                    {m.former && <span className="badge badge-draft">退会・削除済み</span>}
                  </th>
                  <td>{m.registered}</td>
                  <td>{m.attended}</td>
                  <td>{m.absent}</td>
                  <td>{m.unchecked}</td>
                  <td>{formatRate(m)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="stack">
        <h2 className="list-heading">イベントごと</h2>
        {summary.events.length === 0 ? (
          <p>この期間に開いたイベントはありません。</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">イベント</th>
                  <th scope="col">申込</th>
                  <th scope="col">出席</th>
                  <th scope="col">欠席</th>
                  <th scope="col">未確認</th>
                  <th scope="col">出席率</th>
                </tr>
              </thead>
              <tbody>
                {summary.events.map((e) => (
                  <tr key={e.event.id}>
                    <th scope="row">
                      <Link to={`/admin/events/${e.event.id}`}>{e.event.title}</Link>
                      <span className="table-sub">{formatEventDate(e.event.startAt.toDate(), e.event.endAt.toDate())}</span>
                    </th>
                    <td>{e.registered}</td>
                    <td>{e.attended}</td>
                    <td>{e.absent}</td>
                    <td>{e.unchecked}</td>
                    <td>{formatRate(e)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
