// SMTP でメールを送る（nodemailer）。設定は環境変数から読む（Actions では Secrets と Variables で渡す）。
//   SMTP_USER / SMTP_PASSWORD  必須。SMTP サーバーにログインするアカウントとパスワード
//   SMTP_FROM                  省略可。差出人のアドレス。省略すると SMTP_USER
//                              （Gmail でエイリアスにするときは、「他のアドレスからメールを送信」に登録しておく）
//   SMTP_HOST / SMTP_PORT      省略時は smtp.gmail.com / 465
//   REPLY_TO                   省略可。返信先
// 差出人の表示名はグループ名にする。
import { createTransport } from 'nodemailer';
import type { Mail } from './messages';
import { RecipientError, type Recipient, type SendMail } from './notify';

export interface SmtpSettings {
  user: string;
  password: string;
  /** 差出人のアドレス */
  from: string;
  host: string;
  port: number;
  replyTo?: string;
}

export function smtpSettings(env = process.env): SmtpSettings {
  const user = env.SMTP_USER;
  const password = env.SMTP_PASSWORD;
  if (!user || !password) throw new Error('環境変数 SMTP_USER と SMTP_PASSWORD を設定してください');
  const port = Number(env.SMTP_PORT || 465);
  if (!Number.isInteger(port) || port <= 0) throw new Error('環境変数 SMTP_PORT はポート番号で指定してください');
  const from = env.SMTP_FROM?.trim() || user;
  if (!/^[^\s@]+@[^\s@]+$/.test(from)) throw new Error('環境変数 SMTP_FROM はメールアドレスで指定してください');
  return { user, password, from, host: env.SMTP_HOST || 'smtp.gmail.com', port, replyTo: env.REPLY_TO || undefined };
}

/**
 * nodemailer のエラーが、宛先そのものの問題か。RCPT TO を 5xx で断られた（4xx は一時的なので除く）か、宛先の形が正しくない
 */
export function isRecipientRejection(e: unknown): boolean {
  if (typeof e !== 'object' || e === null) return false;
  const err = e as { code?: string; command?: string; responseCode?: number; message?: string };
  if (err.code !== 'EENVELOPE') return false;
  if (err.command === 'RCPT TO') return (err.responseCode ?? 0) >= 500;
  return err.command === 'API' && /^(Invalid recipient|No recipients defined)/.test(err.message ?? '');
}

export function createSender(settings: SmtpSettings, fromName: string): { send: SendMail; close: () => void } {
  const transport = createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.port === 465, // 465 は最初から TLS、587 などは STARTTLS
    auth: { user: settings.user, pass: settings.password },
  });
  const from = { name: fromName, address: settings.from };

  const send = async (to: Recipient, mail: Mail) => {
    try {
      await sendOne(to, mail);
    } catch (e) {
      if (isRecipientRejection(e)) throw new RecipientError((e as Error).message);
      throw e;
    }
  };
  const sendOne = async (to: Recipient, mail: Mail) => {
    await transport.sendMail({
      from,
      to: { name: to.name, address: to.email },
      // 問い合わせの通知は送った人に返信できるようにする。それ以外は既定の返信先
      replyTo: mail.replyTo ? { name: mail.replyTo.name, address: mail.replyTo.email } : settings.replyTo,
      subject: mail.subject,
      text: mail.text,
    });
  };
  return { send, close: () => transport.close() };
}
