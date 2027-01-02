import { describe, expect, it, vi } from 'vitest';
import { createAccountMail } from '../server/account-mail.js';

const env = {
  P35_DEMO_MODE: 'true', P35_TEST_EMAILS: ' member@example.test ',
  BREVO_API_KEY: 'synthetic-key', BREVO_SENDER_EMAIL: 'sender@example.test',
};

describe('transactional transport', () => {
  it('only submits an exact authorized recipient, as plain text', async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 201 }));
    const mail = createAccountMail(env, fetch);
    const message = { to: 'member@example.test', subject: 'Demo', text: 'Text' };
    expect(await mail.send({ ...message, to: 'other@member.example.test' })).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect(await mail.send(message)).toBe(true);
    expect(fetch).toHaveBeenCalledOnce();
    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    const payload = JSON.parse(options.body);
    expect(payload.to).toEqual([{ email: message.to }]);
    expect(payload.textContent).toBe(message.text);
    expect(payload.htmlContent).toBeUndefined();
    expect(options.redirect).toBe('error');
  });

  it('fails closed without configuration and does not retry an ambiguous response', async () => {
    const fetch = vi.fn(async () => { throw new Error('timeout'); });
    const message = { to: 'member@example.test', subject: 'Demo', text: 'Text' };
    expect(await createAccountMail({}, fetch).send(message)).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect(await createAccountMail(env, fetch).send(message)).toBe(false);
    expect(fetch).toHaveBeenCalledOnce();
  });
});
