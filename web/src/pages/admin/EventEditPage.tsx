// イベントの作成（/admin/events/new）と編集（/admin/events/:id）。編集では、申込がなければ削除もできる。
// 公開して保存するときに選べば、メンバー全員へのお知らせのメールも作る（lib/announce.ts）
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useAdminMember } from '@/components/RequireAdmin';
import { Loading, LoadError } from '@/components/Status';
import { TextField } from '@/components/TextField';
import { announcementMail, announcementRecipients, eventPageUrl } from '@/lib/announce';
import { changeMail, changedItemLabel, eventChanges } from '@/lib/eventChange';
import { listRegistrations } from '@/lib/registrations';
import { isPermissionDenied } from '@/lib/errors';
import { copyForm, emptyEventForm, eventToForm, formToInput, withStartAt, type EventFormValues } from '@/lib/eventForm';
import {
  ONLINE_VENUE,
  checkLabelOf,
  createEvent,
  deleteEvent,
  getEvent,
  getOnlineAccess,
  updateEvent,
  type EventDoc,
  type EventInput,
} from '@/lib/events';
import { db } from '@/lib/firebase';
import { LIMITS } from '@/lib/limits';
import { createMail, recipientOf } from '@/lib/mails';
import { listMembers, wantsAnnouncements } from '@/lib/membership';
import { adminEventsKey } from './adminEventsKey';
import { mailsKey } from './adminKeys';
import { Registrants } from './Registrants';
import { Waitlist } from './Waitlist';

export function EventNewPage() {
  // ?from=<イベントの ID> なら、そのイベントを複製する
  const [params] = useSearchParams();
  const from = params.get('from');
  const source = useQuery({ queryKey: [...adminEventsKey, from], queryFn: () => getEvent(db, from!), enabled: !!from });
  const access = useQuery({
    queryKey: [...adminEventsKey, from, 'online'],
    queryFn: () => getOnlineAccess(db, from!),
    enabled: !!source.data?.online,
  });
  if (!from) return <EventForm event={null} />;
  if (source.isPending || (source.data?.online && access.isPending)) return <Loading />;
  if (source.isError || access.isError) return <LoadError />;
  if (!source.data) return <EventForm event={null} />;
  const initial = copyForm(eventToForm(source.data, access.data ?? ''), new Date());
  return <EventForm key={from} event={null} initial={initial} copiedFrom={source.data.title} />;
}

export function EventEditPage() {
  const { id = '' } = useParams();
  const event = useQuery({ queryKey: [...adminEventsKey, id], queryFn: () => getEvent(db, id) });
  // 接続先は、イベントとは別のドキュメントにある（申し込んだ人と管理者だけが読める）
  const onlineAccess = useQuery({
    queryKey: [...adminEventsKey, id, 'online'],
    queryFn: () => getOnlineAccess(db, id),
    enabled: !!event.data?.online,
  });

  if (event.isPending || (event.data?.online && onlineAccess.isPending)) return <Loading />;
  if (event.isError || onlineAccess.isError) return <LoadError />;
  if (!event.data) {
    return (
      <main className="main">
        <section className="card">
          <h1 className="card-title">イベントが見つかりません</h1>
          <p>削除された可能性があります。</p>
          <Link to="/admin/events" className="button-secondary">
            イベント管理へ戻る
          </Link>
        </section>
      </main>
    );
  }
  // 読み直したときにフォームを作り直すよう、更新日時を key にする
  return (
    <EventForm key={event.data.updatedAt?.toMillis() ?? 0} event={event.data} onlineAccess={onlineAccess.data ?? ''} />
  );
}

function EventForm({
  event,
  onlineAccess = '',
  initial,
  copiedFrom,
}: {
  event: EventDoc | null;
  onlineAccess?: string;
  /** 複製するときの最初の値 */
  initial?: EventFormValues;
  /** 複製したときの元のイベントのタイトル */
  copiedFrom?: string;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const me = useAdminMember();
  const [values, setValues] = useState<EventFormValues>(
    event ? eventToForm(event, onlineAccess) : (initial ?? emptyEventForm),
  );
  const [errors, setErrors] = useState<string[]>([]);
  const formId = useId();
  // 保存したら、メンバー全員にお知らせのメールを作る（公開するときだけ選べる。うっかり送らないよう、最初は外しておく）
  const [announce, setAnnounce] = useState(false);
  const registrationCount = event?.registrationCount ?? 0;
  // 申込があるイベントの日時・会場などを変えたり、中止にしたりしたときに、申込者に知らせる。
  // 知らせる中身があるときだけ選べ、最初から選んである（申込者が知らないままになるのを防ぐため）
  const [notifyRegistrants, setNotifyRegistrants] = useState(true);
  const preview = formToInput(values, registrationCount);
  const changes = event && preview.ok ? eventChanges(event, onlineAccess, preview.input) : [];
  const cancelling = !!event && values.cancelled && !event.cancelled;
  const canNotify = !!event && registrationCount > 0 && event.published && (cancelling || (changes.length > 0 && !values.cancelled));

  const set =
    <K extends keyof EventFormValues>(key: K) =>
    (value: EventFormValues[K]) =>
      setValues((v) => ({ ...v, [key]: value }));

  const save = useMutation({
    mutationFn: async (input: EventInput) => {
      let id = event?.id;
      if (id) await updateEvent(db, id, input);
      else id = await createEvent(db, input);
      if (event && canNotify && notifyRegistrants) {
        try {
          const registrants = await listRegistrations(db, id);
          const mail = changeMail(input, changes, eventPageUrl(location.origin, import.meta.env.BASE_URL, id), cancelling);
          if (registrants.length > 0) {
            await createMail(db, me, { ...mail, recipients: registrants.map(recipientOf).slice(0, LIMITS.mailRecipients) });
          }
        } catch {
          return { announceFailed: true };
        }
      }
      if (announce && input.published && !input.cancelled) {
        try {
          const members = await listMembers(db);
          const mail = announcementMail(input, eventPageUrl(location.origin, import.meta.env.BASE_URL, id));
          await createMail(db, me, { ...mail, recipients: announcementRecipients(members.filter(wantsAnnouncements).map(recipientOf)) });
        } catch {
          return { announceFailed: true };
        }
      }
      return { announceFailed: false };
    },
    // お知らせのメールだけ作れなかったときも、イベントは保存できているので一覧に戻り、そこで知らせる
    // （この画面に残ると、新しいイベントをもう一度保存して二重に作ってしまうため）
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: adminEventsKey });
      await queryClient.invalidateQueries({ queryKey: mailsKey });
      navigate('/admin/events', { state: result.announceFailed ? { announceFailed: true } : null });
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const result = formToInput(values, registrationCount);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors([]);
    save.mutate(result.input);
  }

  const saveError = save.isError
    ? isPermissionDenied(save.error)
      ? '保存できませんでした。ほかの管理者が編集したか、申込が増えて定員を下回った可能性があります。再読み込みしてから、もう一度お試しください。'
      : '保存できませんでした。通信状況を確認して、もう一度お試しください。'
    : null;

  return (
    <main className="main">
      <p className="back">
        <Link to="/admin/events">← イベント管理</Link>
      </p>
      <h1>{event ? 'イベントを編集' : '新しいイベント'}</h1>
      {copiedFrom && (
        <p className="notice" role="status">
          「{copiedFrom}」を複製しました。日時は、同じ曜日・時刻のまま、これから先のいちばん近い週にしてあります。下書きになっているので、内容を確かめてから公開してください。
        </p>
      )}
      {event && <Registrants eventId={event.id} checkLabel={checkLabelOf(event)} />}
      {event && <Waitlist event={event} />}
      <form className="card" onSubmit={handleSubmit} noValidate aria-labelledby={`${formId}-title`}>
        <h2 className="card-title" id={`${formId}-title`}>
          イベントの内容
        </h2>
        {event && <p className="help">申込：{registrationCount} 人。定員は、申込数より少なくできません。</p>}

        <TextField label="タイトル" value={values.title} onChange={set('title')} maxLength={LIMITS.eventTitle} required />
        <DateTimeField
          label="開始日時"
          value={values.startAt}
          onChange={(value) => setValues((v) => withStartAt(v, value))}
          required
        />
        <DateTimeField label="終了日時" value={values.endAt} onChange={set('endAt')} required />
        <DateTimeField
          label="申込の締切"
          value={values.deadlineAt}
          onChange={set('deadlineAt')}
          help="空にすると、開始日時が締切になります。"
        />
        <label className="checkbox">
          <input type="checkbox" checked={values.online} onChange={(e) => set('online')(e.target.checked)} />
          <span>オンラインで開催</span>
        </label>
        <TextField
          label="会場"
          value={values.online ? ONLINE_VENUE : values.venue}
          onChange={set('venue')}
          maxLength={LIMITS.eventVenue}
          required={!values.online}
          disabled={values.online}
        />
        <TextField
          label="住所"
          value={values.online ? '' : values.address}
          onChange={set('address')}
          maxLength={LIMITS.eventAddress}
          disabled={values.online}
          help="地図を開くときなどに使います。"
        />
        <TextField
          label="接続先"
          value={values.online ? values.onlineAccess : ''}
          onChange={set('onlineAccess')}
          maxLength={LIMITS.eventOnlineAccess}
          disabled={!values.online}
          multiline
          rows={3}
          help="オンラインのときに入れます。URL やミーティング ID、パスコードなど。申し込んだ人だけに表示し、受付とリマインドのメールにも載せます。決まっていなければ空のままでかまいません。"
        />
        <CapacityField value={values.capacity} onChange={set('capacity')} />
        <TextField
          label="印を付ける欄の名前"
          value={values.checkLabel}
          onChange={set('checkLabel')}
          maxLength={LIMITS.eventCheckLabel}
          help="申込者の一覧に、人ごとに印を付けるボタンを出します（例：集金、同意書、資料の受け取り）。空なら「集金」になります。名簿の印刷と CSV の欄の名前にもなります。"
        />
        <TextField
          label="本文"
          value={values.body}
          onChange={set('body')}
          maxLength={LIMITS.eventBody}
          multiline
          markdown
          rows={10}
          help="Markdown で書けます（見出しは ##、箇条書きは - など）。「プレビュー」で表示を確かめられます。"
        />
        <label className="checkbox">
          <input type="checkbox" checked={values.published} onChange={(e) => set('published')(e.target.checked)} />
          <span>公開する（チェックを外すと下書きになり、管理者だけが見られます）</span>
        </label>
        {event && (
          <label className="checkbox">
            <input type="checkbox" checked={values.cancelled} onChange={(e) => set('cancelled')(e.target.checked)} />
            <span>
              中止にする（メンバーにはイベントが「中止」と表示され、申し込めなくなります。申込の記録は残ります。外すと元に戻ります）
            </span>
          </label>
        )}
        <label className="checkbox">
          <input
            type="checkbox"
            checked={announce && values.published && !values.cancelled}
            disabled={!values.published || values.cancelled}
            onChange={(e) => setAnnounce(e.target.checked)}
          />
          <span>
            保存したら、メンバー全員にこのイベントをメールで知らせる（日時・会場・ページの URL
            を、次の毎時の送信で送ります。接続先は載せません。送る前なら「メール」の画面から取りやめられます）
          </span>
        </label>
        {canNotify && (
          <div className="notice-warning" role="status">
            <label className="checkbox">
              <input type="checkbox" checked={notifyRegistrants} onChange={(e) => setNotifyRegistrants(e.target.checked)} />
              <span>
                {cancelling
                  ? `保存したら、申込者 ${registrationCount} 人に、中止をメールで知らせる`
                  : `保存したら、申込者 ${registrationCount} 人に、変更（${changes.map(changedItemLabel).join('、')}）をメールで知らせる`}
                （次の毎時の送信で送ります。送る前なら「メール」の画面から取りやめられます）
              </span>
            </label>
          </div>
        )}

        {errors.length > 0 && (
          <ul className="error" role="alert">
            {errors.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        )}
        {saveError && (
          <p className="error" role="alert">
            {saveError}
          </p>
        )}

        <div className="actions">
          <button type="submit" className="button-primary" disabled={save.isPending}>
            {event ? '保存する' : '作成する'}
          </button>
          <Link to="/admin/events" className="button-secondary">
            やめる
          </Link>
        </div>
      </form>

      {event && (
        <section className="card">
          <h2 className="card-title">イベントの複製</h2>
          <p>このイベントの内容で、新しいイベント（下書き）を作ります。定例会の次の回を作るときに使います。申込者は写しません。</p>
          <Link to={`/admin/events/new?from=${event.id}`} className="button-secondary">
            このイベントを複製する
          </Link>
        </section>
      )}

      {event && <DeleteSection event={event} />}
    </main>
  );
}

function DateTimeField(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  help?: string;
}) {
  const id = useId();
  const helpId = props.help ? `${id}-help` : undefined;
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {props.label}
        {props.required && <span className="tag">必須</span>}
      </label>
      <input
        id={id}
        className="input"
        type="datetime-local"
        value={props.value}
        required={props.required}
        aria-describedby={helpId}
        onChange={(e) => props.onChange(e.target.value)}
      />
      {props.help && (
        <span className="help" id={helpId}>
          {props.help}
        </span>
      )}
    </div>
  );
}

function CapacityField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        定員
      </label>
      <input
        id={id}
        className="input input-short"
        type="text"
        inputMode="numeric"
        value={value}
        aria-describedby={`${id}-help`}
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="help" id={`${id}-help`}>
        人数を入れます。空にすると定員なしになります。
      </span>
    </div>
  );
}

function DeleteSection({ event }: { event: EventDoc }) {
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
