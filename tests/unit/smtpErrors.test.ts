import { describe, expect, it } from 'vitest';
import { isRecipientRejection } from '../../scripts/lib/smtp';

describe('宛先の問題による送信の失敗', () => {
  it('RCPT TO を 5xx で断られたら、宛先の問題', () => {
    expect(isRecipientRejection({ code: 'EENVELOPE', command: 'RCPT TO', responseCode: 550 })).toBe(true);
    expect(isRecipientRejection({ code: 'EENVELOPE', command: 'RCPT TO', responseCode: 553 })).toBe(true);
  });

  it('4xx（一時的な失敗）は、宛先の問題にしない', () => {
    expect(isRecipientRejection({ code: 'EENVELOPE', command: 'RCPT TO', responseCode: 450 })).toBe(false);
  });

  it('宛先の形が正しくないときは、宛先の問題', () => {
    expect(isRecipientRejection({ code: 'EENVELOPE', command: 'API', message: 'Invalid recipient "a<b"' })).toBe(true);
    expect(isRecipientRejection({ code: 'EENVELOPE', command: 'API', message: 'No recipients defined' })).toBe(true);
  });

  it('差出人や認証、接続の失敗は、宛先の問題にしない', () => {
    expect(isRecipientRejection({ code: 'EENVELOPE', command: 'MAIL FROM', responseCode: 550 })).toBe(false);
    expect(isRecipientRejection({ code: 'EENVELOPE', command: 'API', message: 'Invalid sender "x"' })).toBe(false);
    expect(isRecipientRejection({ code: 'EAUTH', command: 'AUTH PLAIN', responseCode: 535 })).toBe(false);
    expect(isRecipientRejection(new Error('connect ECONNREFUSED'))).toBe(false);
    expect(isRecipientRejection(null)).toBe(false);
  });
});
