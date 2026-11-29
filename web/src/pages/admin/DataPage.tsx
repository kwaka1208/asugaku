// データの書き出しと取り込み（特権管理者だけ）。
// 書き出しは、サイトのデータをすべて 1 つのファイル（JSON）にする。取り込みは、いまのデータをすべて消して、ファイルの内容に置き換える。
// 別のサイトから取り込んだメンバーは、その人が初めてログインしたときに、メールアドレスで元のデータにつなぐ（relink.ts）
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link, Navigate } from 'react-router';
import { useAdminMember } from '@/components/RequireAdmin';
import { LoadError, Loading } from '@/components/Status';
import { DataFileError, dataFileName, parseDataFile, summarize, type DataFile } from '@/lib/dataFile';
import { cancelImport, exportData, importData, isImporting, type ImportProgress } from '@/lib/dataTransfer';
import { db } from '@/lib/firebase';
import { formatDateTime } from '@/lib/format';
import type { SignedInUser } from '@/lib/membership';
import { useSession } from '@/session/SessionProvider';
import { importingKey } from './adminKeys';

type Message = { kind: 'done' | 'error'; text: string } | null;

export function DataPage() {
  const me = useAdminMember();
  const { state } = useSession();
  const importing = useQuery({ queryKey: importingKey, queryFn: () => isImporting(db), enabled: me.role === 'owner' });

  if (me.role !== 'owner') return <Navigate to="/admin/settings" replace />;
  if (state.status === 'loading' || importing.isPending) return <Loading />;
  if (state.status === 'error' || state.session.kind !== 'member' || importing.isError) return <LoadError />;
  const { user } = state.session;

  return (
    <main className="main">
      <p className="back">
        <Link to="/admin/settings">← 設定</Link>
      </p>
      <h1>データの書き出しと取り込み</h1>
      {importing.data && <InterruptedNotice />}
      <ExportCard user={user} />
      <ImportCard user={user} />
    </main>
  );
}

/** 前の取り込みが途中で止まっているとき */
function InterruptedNotice() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function cancel() {
    setBusy(true);
    setError(false);
    try {
      await cancelImport(db);
      await queryClient.invalidateQueries({ queryKey: importingKey });
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="notice-warning" role="alert">
      <p>
        前回の取り込みが、途中で止まっています。データの一部だけが入った状態かもしれません。同じファイルをもう一度取り込むと、最初からやり直せます。
      </p>
      <p>取り込みを終えるまで、毎時のメール（通知、受付メール、リマインドなど）は送りません。</p>
      {error && <p>取り込みをやめられませんでした。通信状況を確認して、もう一度お試しください。</p>}
      <button type="button" className="button-secondary" disabled={busy} onClick={() => void cancel()}>
        取り込みをやめて、いまの状態で使う
      </button>
    </div>
  );
}

function ExportCard({ user }: { user: SignedInUser }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);

  async function download() {
    setBusy(true);
    setMessage(null);
    try {
      const file = await exportData(db, user);
      const blob = new Blob([JSON.stringify(file, null, 1)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = dataFileName(new Date());
      a.click();
      URL.revokeObjectURL(url);
      setMessage({ kind: 'done', text: `書き出しました（${file.documents.length} 件のデータ）。` });
    } catch {
      setMessage({ kind: 'error', text: '書き出せませんでした。通信状況を確認して、もう一度お試しください。' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" aria-labelledby="data-export">
      <h2 id="data-export" className="card-title">
        書き出す
      </h2>
      <p>
        サイトのデータをすべて、1 つのファイルに保存します。グループの情報、メンバー（自己紹介と画像を含む）、参加申し込み、イベントと申込、掲示板、メール、問い合わせが入ります。
      </p>
      <p className="help">
        ファイルには、メンバーの本名やメールアドレスが入っています。人に渡したり、誰でも見られる場所に置いたりしないでください。
      </p>
      {message && (
        <p className={message.kind === 'done' ? 'notice' : 'error'} role={message.kind === 'done' ? 'status' : 'alert'}>
          {message.text}
        </p>
      )}
      <button type="button" className="button-primary" disabled={busy} onClick={() => void download()}>
        {busy ? '書き出しています…' : '書き出す'}
      </button>
    </section>
  );
}

const STEP_LABELS: Record<ImportProgress['step'], string> = {
  deleting: 'いまのデータを消しています',
  writing: 'ファイルの内容を書き込んでいます',
  finishing: '仕上げています',
};

function ImportCard({ user }: { user: SignedInUser }) {
  const queryClient = useQueryClient();
  const { refresh } = useSession();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<DataFile | null>(null);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [message, setMessage] = useState<Message>(null);
  const busy = progress !== null;

  async function pick(picked: File | undefined) {
    if (fileRef.current) fileRef.current.value = '';
    if (!picked) return;
    setMessage(null);
    setFile(null);
    try {
      const parsed = parseDataFile(await picked.text());
      if (parsed.ownerEmail !== user.email) {
        throw new DataFileError(
          `このファイルの特権管理者は ${parsed.ownerEmail} です。取り込めるのは、同じ Google アカウントでログインしたときだけです。`,
        );
      }
      setFile(parsed);
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof DataFileError ? e.message : 'ファイルを読めませんでした。' });
    }
  }

  async function run(target: DataFile) {
    setMessage(null);
    setProgress({ step: 'deleting', done: 0, total: 0 });
    try {
      await importData(db, user, target, setProgress);
      setFile(null);
      setMessage({ kind: 'done', text: '取り込みました。' });
    } catch (e) {
      setMessage({
        kind: 'error',
        text:
          e instanceof DataFileError
            ? e.message
            : '取り込めませんでした。通信状況を確認して、同じファイルをもう一度取り込んでください。',
      });
    } finally {
      setProgress(null);
      // 画面に出している内容は、すべて読み直す
      await queryClient.invalidateQueries();
      await refresh();
    }
  }

  const summary = file ? summarize(file) : null;

  return (
    <section className="card" aria-labelledby="data-import">
      <h2 id="data-import" className="card-title">
        取り込む
      </h2>
      <p>
        書き出したファイルから、データを戻します。<strong>いまのデータはすべて消え、ファイルの内容に置き換わります。</strong>
        取り込めるのは、ファイルを書き出したときの特権管理者と同じ Google アカウントでログインしたときだけです。
      </p>
      <p className="help">
        別のサイトで書き出したファイルも取り込めます。サイトが変わると、メンバーのログインの情報は引き継げません。メンバーが同じ Google アカウントで初めてログインしたときに、メールアドレスで元のデータ（申込、掲示板の書き込み、自己紹介など）につなぎます。それまでも、メンバー管理の一覧に出て、メールも届きます。
      </p>

      <input
        ref={fileRef}
        className="visually-hidden"
        type="file"
        accept="application/json,.json"
        aria-label="取り込むファイル"
        onChange={(e) => void pick(e.target.files?.[0])}
      />

      {summary && file ? (
        <div className="confirm" role="group" aria-label="取り込みの確認">
          <dl className="summary">
            <dt>グループ名</dt>
            <dd>{summary.groupName}</dd>
            <dt>書き出した日時</dt>
            <dd>{formatDateTime(summary.exportedAt)}</dd>
            <dt>メンバー</dt>
            <dd>{summary.members} 人（参加申し込み {summary.applications} 件）</dd>
            <dt>イベント</dt>
            <dd>
              {summary.events} 件（申込 {summary.registrations} 件）
            </dd>
            <dt>掲示板</dt>
            <dd>
              話題 {summary.topics} 件（返信 {summary.replies} 件）
            </dd>
            <dt>メール・問い合わせ</dt>
            <dd>
              メール {summary.mails} 件、問い合わせ {summary.inquiries} 件
            </dd>
          </dl>
          <p>いまのデータをすべて消して、このファイルの内容に置き換えます。元に戻すことはできません。</p>
          {progress && (
            <p role="status">
              {STEP_LABELS[progress.step]}
              {progress.total > 0 && `（${progress.done} / ${progress.total}）`}…
            </p>
          )}
          <div className="actions">
            <button type="button" className="button-danger" disabled={busy} onClick={() => void run(file)}>
              置き換えて取り込む
            </button>
            <button type="button" className="button-secondary" disabled={busy} onClick={() => setFile(null)}>
              やめる
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="button-secondary" onClick={() => fileRef.current?.click()}>
          ファイルを選ぶ
        </button>
      )}
      {message && (
        <p className={message.kind === 'done' ? 'notice' : 'error'} role={message.kind === 'done' ? 'status' : 'alert'}>
          {message.text}
        </p>
      )}
    </section>
  );
}
