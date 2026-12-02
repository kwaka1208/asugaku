// イベントの出欠（管理者）。申込（events/{eventId}/registrations/{uid}）の attended に、出席は true、欠席は false を書く。
// まだ付けていなければ attended はない（未確認）。付けられるのは管理者だけで、ほかの項目は同時に変えられない（ルールで確かめる）。
// 集計は、開始日時を過ぎたイベントの申込を collectionGroup でまとめて読み、メンバーごと・イベントごとに数える
import {
  collectionGroup,
  deleteField,
  doc,
  getDocs,
  updateDoc,
  type Firestore,
  type Timestamp,
} from 'firebase/firestore';
import type { EventDoc } from './events';
import type { Member } from './membership';

/** 出欠。null は未確認 */
export type Attendance = boolean | null;

/** 出欠を付ける。null なら付けたものを消して未確認に戻す */
export async function setAttendance(db: Firestore, eventId: string, uid: string, attended: Attendance): Promise<void> {
  await updateDoc(doc(db, 'events', eventId, 'registrations', uid), {
    attended: attended === null ? deleteField() : attended,
  });
}

/** イベントで決めた欄（既定は集金）の印を付ける（管理者）。false なら印を消す（まだ） */
export async function setPaid(db: Firestore, eventId: string, uid: string, paid: boolean): Promise<void> {
  await updateDoc(doc(db, 'events', eventId, 'registrations', uid), { paid: paid ? true : deleteField() });
}

/** 集計に使う申込 1 件 */
export interface AttendanceRecord {
  eventId: string;
  uid: string;
  realName: string;
  nickname: string;
  email: string;
  attended: Attendance;
}

/** すべての申込を読む（管理者だけ）。どのイベントの申込かは、パスから取る */
export async function listAllRegistrations(db: Firestore): Promise<AttendanceRecord[]> {
  const snap = await getDocs(collectionGroup(db, 'registrations'));
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      eventId: d.ref.parent.parent!.id,
      uid: d.id,
      realName: data.realName ?? '',
      nickname: data.nickname ?? '',
      email: data.email ?? '',
      attended: typeof data.attended === 'boolean' ? data.attended : null,
    };
  });
}

export interface Counts {
  /** 申し込んだ数 */
  registered: number;
  attended: number;
  absent: number;
  /** 出欠を付けていない数 */
  unchecked: number;
}

/** 出席率（出席 ÷（出席＋欠席））。どちらも 0 なら null */
export function attendanceRate(c: Counts): number | null {
  const checked = c.attended + c.absent;
  return checked === 0 ? null : c.attended / checked;
}

/** 出席率を「75%」のように書く。出せなければ「—」 */
export function formatRate(c: Counts): string {
  const rate = attendanceRate(c);
  return rate === null ? '—' : `${Math.round(rate * 100)}%`;
}

export interface MemberRow extends Counts {
  uid: string;
  realName: string;
  nickname: string;
  email: string;
  /** もうメンバーでない（退会した・削除された） */
  former: boolean;
}

export interface EventRow extends Counts {
  event: EventDoc;
}

export interface AttendanceSummary {
  /** 集計したイベント（開始日時の新しい順） */
  events: EventRow[];
  /** メンバーごと。今のメンバーを参加の記録の多い順に並べ、そのあとに、もうメンバーでない人 */
  members: MemberRow[];
  /** 出欠の一覧（イベントの新しい順、その中は名前の順） */
  details: { event: EventDoc; record: AttendanceRecord }[];
}

const emptyCounts = (): Counts => ({ registered: 0, attended: 0, absent: 0, unchecked: 0 });

function add(c: Counts, a: Attendance) {
  c.registered++;
  if (a === true) c.attended++;
  else if (a === false) c.absent++;
  else c.unchecked++;
}

/**
 * 開始日時が now より前で、since 以降のイベントの申込を集計する（since が null なら、すべての過去のイベント）。
 * 今のメンバーは、申込がなくても 0 件として並べる
 */
export function summarize(
  events: EventDoc[],
  records: AttendanceRecord[],
  members: Member[],
  now: Date,
  since: Date | null = null,
): AttendanceSummary {
  const past = events
    .filter((e) => e.startAt.toMillis() < now.getTime() && (!since || e.startAt.toMillis() >= since.getTime()))
    .sort((a, b) => b.startAt.toMillis() - a.startAt.toMillis());
  const pastById = new Map(past.map((e) => [e.id, e]));

  const eventRows = new Map(past.map((e) => [e.id, { event: e, ...emptyCounts() }]));
  const memberRows = new Map<string, MemberRow>(
    members.map((m) => [
      m.uid,
      { uid: m.uid, realName: m.realName, nickname: m.nickname, email: m.email, former: false, ...emptyCounts() },
    ]),
  );
  const details: AttendanceSummary['details'] = [];

  for (const r of records) {
    const event = pastById.get(r.eventId);
    if (!event) continue;
    add(eventRows.get(r.eventId)!, r.attended);
    let row = memberRows.get(r.uid);
    if (!row) {
      // もうメンバーでない人は、申込に残っている名前の写しで出す
      row = { uid: r.uid, realName: r.realName, nickname: r.nickname, email: r.email, former: true, ...emptyCounts() };
      memberRows.set(r.uid, row);
    }
    add(row, r.attended);
    // 出欠の一覧も、今のメンバーは今の名前で出す（メンバーごとの集計とそろえる）
    details.push({ event, record: { ...r, realName: row.realName, nickname: row.nickname, email: row.email } });
  }

  const byName = (a: { realName: string }, b: { realName: string }) => a.realName.localeCompare(b.realName, 'ja');
  const memberList = [...memberRows.values()].sort(
    (a, b) => Number(a.former) - Number(b.former) || b.attended - a.attended || b.registered - a.registered || byName(a, b),
  );
  details.sort((a, b) => b.event.startAt.toMillis() - a.event.startAt.toMillis() || byName(a.record, b.record));

  return { events: [...eventRows.values()], members: memberList, details };
}

// ---------------------------------------------------------------- CSV

/** CSV の 1 つの値。表計算ソフトで式として動かないよう、=+-@ で始まる値の前に ' を付ける */
function cell(value: string | number): string {
  let s = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * 行を CSV にする。Excel で文字化けしないよう、先頭に BOM を付け、改行は CRLF にする
 */
export function toCsv(rows: (string | number)[][]): string {
  return '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

const label = (a: Attendance) => (a === true ? '出席' : a === false ? '欠席' : '未確認');

function dateText(t: Timestamp): string {
  const d = new Date(t.toMillis() + 9 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** メンバーごとの集計の CSV */
export function membersCsv(summary: AttendanceSummary): string {
  return toCsv([
    ['名前（本名）', 'ニックネーム', 'メールアドレス', '申込', '出席', '欠席', '未確認', '出席率', '備考'],
    ...summary.members.map((m) => [
      m.realName,
      m.nickname,
      m.email,
      m.registered,
      m.attended,
      m.absent,
      m.unchecked,
      formatRate(m) === '—' ? '' : formatRate(m),
      m.former ? '退会・削除済み' : '',
    ]),
  ]);
}

/** イベントごとの集計の CSV（日付は日本時間） */
export function eventsCsv(summary: AttendanceSummary): string {
  return toCsv([
    ['日付', 'イベント', '申込', '出席', '欠席', '未確認', '出席率'],
    ...summary.events.map((e) => [
      dateText(e.event.startAt),
      e.event.title,
      e.registered,
      e.attended,
      e.absent,
      e.unchecked,
      formatRate(e) === '—' ? '' : formatRate(e),
    ]),
  ]);
}

/** 出欠の一覧（申込 1 件で 1 行）の CSV */
export function detailsCsv(summary: AttendanceSummary): string {
  return toCsv([
    ['日付', 'イベント', '名前（本名）', 'ニックネーム', 'メールアドレス', '出欠'],
    ...summary.details.map(({ event, record }) => [
      dateText(event.startAt),
      event.title,
      record.realName,
      record.nickname,
      record.email,
      label(record.attended),
    ]),
  ]);
}

/** ダウンロードするファイルの名前（例：attendance-members-20261202.csv。日付は日本時間） */
export function csvFileName(kind: 'members' | 'events' | 'details', now: Date): string {
  const d = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `attendance-${kind}-${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}.csv`;
}

export { label as attendanceLabel };
