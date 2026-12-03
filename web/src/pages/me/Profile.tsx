// マイページ：名前・自己紹介の表示と編集
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router';
import { Avatar } from '@/components/Avatar';
import { Loading, LoadError } from '@/components/Status';
import { TextField } from '@/components/TextField';
import { AvatarError, makeAvatar } from '@/lib/avatar';
import { getDirectoryEntry, isValidUrl, normalizeUrl, saveIntroduction } from '@/lib/directory';
import { directoryKeys } from '@/lib/directoryKeys';
import { isPermissionDenied } from '@/lib/errors';
import { eventKeys } from '@/lib/eventKeys';
import { db } from '@/lib/firebase';
import { formatDateTime } from '@/lib/format';
import { LIMITS } from '@/lib/limits';
import { updateProfile, type Member, type Role } from '@/lib/membership';
import { useSession } from '@/session/SessionProvider';

/**
 * あなたの情報。本名、ニックネーム、メンバー一覧に出す画像・自己紹介・URL をまとめて見せ、「変更する」でまとめて編集する
 */
export function Profile({ me, syncEventIds }: { me: Member; syncEventIds: string[] }) {
  const entry = useQuery({ queryKey: directoryKeys.entry(me.uid), queryFn: () => getDirectoryEntry(db, me.uid) });
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const { hash } = useLocation();

  // メンバー一覧の「自分の自己紹介を書く」から来たときは、この欄までスクロールする（#my-intro は前の名前）
  useEffect(() => {
    if (hash === '#my-profile' || hash === '#my-intro') sectionRef.current?.scrollIntoView();
  }, [hash]);

  const intro = {
    bio: entry.data?.bio ?? '',
    url: entry.data?.url ?? '',
    photo: entry.data?.photo ?? '',
  };

  return (
    <section className="card" id="my-profile" ref={sectionRef} aria-labelledby="my-profile-title">
      <h2 id="my-profile-title" className="card-title">
        あなたの情報
      </h2>
      {entry.isPending ? (
        <Loading />
      ) : entry.isError ? (
        <LoadError />
      ) : editing ? (
        <ProfileForm
          me={me}
          intro={intro}
          syncEventIds={syncEventIds}
          onDone={(changed) => {
            setEditing(false);
            setSaved(changed);
          }}
        />
      ) : (
        <>
          {saved && (
            <p className="notice" role="status">
              変更しました。
            </p>
          )}
          <Avatar nickname={me.nickname} photo={intro.photo || undefined} size={96} />
          <dl className="summary">
            <dt>名前（本名）</dt>
            <dd>{me.realName}</dd>
            <dt>ニックネーム</dt>
            <dd>{me.nickname}</dd>
            <dt>自己紹介</dt>
            <dd>{intro.bio || '（まだ書いていません）'}</dd>
            <dt>URL</dt>
            <dd className="directory-url">{intro.url || '（なし）'}</dd>
            <dt>メールアドレス</dt>
            <dd>{me.email}</dd>
            <dt>役割</dt>
            <dd>{roleLabels[me.role]}</dd>
            <dt>参加日時</dt>
            <dd>{me.joinedAt ? formatDateTime(me.joinedAt.toDate()) : '—'}</dd>
          </dl>
          <p className="help">
            画像、ニックネーム、自己紹介、URL は、<Link to="/members">メンバー</Link>
            の一覧に出て、メンバー全員が見られます。本名とメールアドレスは管理者だけが見られます。
          </p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              setSaved(false);
              setEditing(true);
            }}
          >
            変更する
          </button>
        </>
      )}
    </section>
  );
}

export type Intro = { bio: string; url: string; photo: string };

const roleLabels: Record<Role, string> = { owner: '特権管理者', admin: '管理者', member: '参加者' };


export function ProfileForm({
  me,
  intro: initial,
  syncEventIds,
  onDone,
}: {
  me: Member;
  intro: Intro;
  syncEventIds: string[];
  onDone: (changed: boolean) => void;
}) {
  const { refresh } = useSession();
  const queryClient = useQueryClient();
  const [realName, setRealName] = useState(me.realName);
  const [nickname, setNickname] = useState(me.nickname);
  const [bio, setBio] = useState(initial.bio);
  const [url, setUrl] = useState(initial.url);
  const [photo, setPhoto] = useState(initial.photo);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const fileId = useId();

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setPhotoBusy(true);
    setError(null);
    try {
      setPhoto(await makeAvatar(file));
    } catch (e) {
      setError(e instanceof AvatarError ? e.message : 'この画像は読み込めませんでした。別の画像をお試しください。');
    } finally {
      setPhotoBusy(false);
      // 同じファイルを選び直しても、もう一度読み込めるようにする
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const names = { realName: realName.trim(), nickname: nickname.trim() };
    const intro = { bio: bio.trim(), url: normalizeUrl(url), photo };
    if (!isValidUrl(intro.url)) {
      setError('URL は http:// か https:// で始めてください。');
      return;
    }
    const namesChanged = names.realName !== me.realName || names.nickname !== me.nickname;
    const introChanged = intro.bio !== initial.bio || intro.url !== initial.url || intro.photo !== initial.photo;
    if (!namesChanged && !introChanged) {
      onDone(false);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // 名前を先に変える（メンバー一覧のニックネームも、ここで新しくなる）。そのあとで自己紹介を書く
      if (namesChanged) await updateProfile(db, me.uid, names, syncEventIds);
      if (introChanged) await saveIntroduction(db, me.uid, names.nickname, intro);
      await Promise.all([
        namesChanged ? refresh() : Promise.resolve(),
        namesChanged ? queryClient.invalidateQueries({ queryKey: eventKeys.all }) : Promise.resolve(),
        queryClient.invalidateQueries({ queryKey: directoryKeys.all }),
      ]);
      onDone(true);
    } catch (e) {
      // 途中まで済んでから失敗したときも、読み直して今の状態を見せる
      await Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: directoryKeys.all })]).catch(() => {});
      setError(
        isPermissionDenied(e)
          ? '変更できませんでした。入力内容を確認して、もう一度お試しください。'
          : '変更できませんでした。通信状況を確認して、もう一度お試しください。',
      );
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={(e) => void handleSubmit(e)}>
      <TextField
        label="名前（本名）"
        value={realName}
        onChange={setRealName}
        maxLength={LIMITS.personName}
        required
        help="管理者だけが見られます。"
      />
      <TextField
        label="ニックネーム"
        value={nickname}
        onChange={setNickname}
        maxLength={LIMITS.personName}
        required
        help="グループの中で表示する名前です。"
      />
      <div className="field">
        <span className="label" id={`${fileId}-label`}>
          画像
        </span>
        <div className="photo-field">
          <Avatar nickname={nickname.trim() || me.nickname} photo={photo || undefined} size={96} />
          <div className="actions">
            <input
              ref={fileRef}
              id={fileId}
              className="visually-hidden"
              type="file"
              accept="image/*"
              aria-labelledby={`${fileId}-label`}
              onChange={(e) => void handleFile(e.target.files?.[0])}
            />
            <button type="button" className="button-secondary" disabled={busy || photoBusy} onClick={() => fileRef.current?.click()}>
              {photoBusy ? '読み込んでいます…' : photo ? '画像を変える' : '画像を選ぶ'}
            </button>
            {photo && (
              <button type="button" className="button-text" disabled={busy || photoBusy} onClick={() => setPhoto('')}>
                画像を外す
              </button>
            )}
          </div>
        </div>
        <span className="help">真ん中を正方形に切り取って、小さくしてから保存します。メンバー全員が見られます。</span>
      </div>
      <TextField
        label="自己紹介"
        value={bio}
        onChange={setBio}
        maxLength={LIMITS.introBio}
        help={`メンバー全員が見られます。${LIMITS.introBio} 文字までです（今 ${bio.trim().length} 文字）。`}
      />
      <TextField
        label="URL"
        value={url}
        onChange={setUrl}
        maxLength={LIMITS.introUrl}
        help="ひとつだけ書けます。ブログや SNS のページなど。http:// か https:// で始めてください。"
      />
      <p className="help">
        メールアドレスはログインに使っている Google アカウントのものです。ここでは変えられません。
        {syncEventIds.length > 0 && `申し込んでいる開催前のイベント ${syncEventIds.length} 件にも、新しい名前を反映します。`}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="submit" className="button-primary" disabled={busy || photoBusy}>
          保存する
        </button>
        <button type="button" className="button-secondary" disabled={busy} onClick={() => onDone(false)}>
          やめる
        </button>
      </div>
    </form>
  );
}
