import { describe, expect, it } from 'vitest';
import { smtpSettings } from '../../scripts/lib/smtp';

const base = { SMTP_USER: 'owner@gmail.com', SMTP_PASSWORD: 'app-password' };

describe('SMTP の設定', () => {
  it('SMTP_FROM がなければ、SMTP_USER から送る', () => {
    const s = smtpSettings({ ...base });
    expect(s.user).toBe('owner@gmail.com');
    expect(s.from).toBe('owner@gmail.com');
    expect(s.host).toBe('smtp.gmail.com');
    expect(s.port).toBe(465);
  });

  it('空の SMTP_FROM（Variables が未登録）も、SMTP_USER から送る', () => {
    expect(smtpSettings({ ...base, SMTP_FROM: '' }).from).toBe('owner@gmail.com');
    expect(smtpSettings({ ...base, SMTP_FROM: '  ' }).from).toBe('owner@gmail.com');
  });

  it('SMTP_FROM があれば、差出人だけを変える（ログインは SMTP_USER のまま）', () => {
    const s = smtpSettings({ ...base, SMTP_FROM: ' info@example.org ' });
    expect(s.user).toBe('owner@gmail.com');
    expect(s.from).toBe('info@example.org');
  });

  it('SMTP_FROM がメールアドレスでなければ、止める', () => {
    expect(() => smtpSettings({ ...base, SMTP_FROM: 'info' })).toThrow('SMTP_FROM');
  });

  it('SMTP_USER か SMTP_PASSWORD がなければ、止める', () => {
    expect(() => smtpSettings({ SMTP_USER: 'owner@gmail.com' })).toThrow('SMTP_USER');
  });
});
