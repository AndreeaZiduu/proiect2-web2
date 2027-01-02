import { validEmail } from './credentials.js';

export function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

export function createAccountMail(env = {}, fetchMail = fetch) {
  const sender = normalizeEmail(env.BREVO_SENDER_EMAIL);
  const apiKey = env.BREVO_API_KEY?.trim();
  const testEmails = new Set((env.P35_TEST_EMAILS ?? '').split(',').map(normalizeEmail).filter(validEmail));
  const available = Boolean(apiKey && validEmail(sender) && testEmails.size);
  const allows = email => testEmails.has(normalizeEmail(email));
  return {
    demoMode: env.P35_DEMO_MODE !== 'false',
    available,
    allows,
    async send({ to, subject, text, link }) {
      if (!available || !allows(to)) return false;
      try {
        const response = await fetchMail('https://api.brevo.com/v3/smtp/email', {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
          headers: { 'api-key': apiKey, 'content-type': 'application/json' },
          body: JSON.stringify({
            sender: { name: 'AMA Pilates', email: sender }, to: [{ email: normalizeEmail(to) }],
            subject, textContent: link ? text + '\n\n' + link : text,
          }),
        });
        await response.body?.cancel();
        return response.status === 201;
      } catch {
        return false;
      }
    },
  };
}

export function accountLink(origin, path, token) {
  const url = new URL(path, origin);
  url.hash = new URLSearchParams({ token }).toString();
  return url.href;
}
