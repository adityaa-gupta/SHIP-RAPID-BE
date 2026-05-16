import axios from 'axios';

export const initMailer = () => {
  console.log(`[mailer] ready (proxy=${process.env.MAIL_PROXY_URL})`);
};

export const sendMail = async ({
  to,
  subject,
  html,
}: {
  to: string;
  subject: string;
  html: string;
}): Promise<void> => {
  const proxyUrl = process.env.MAIL_PROXY_URL;
  const secret = process.env.MAIL_PROXY_SECRET;

  if (!proxyUrl || !secret) {
    throw new Error('[mailer] MAIL_PROXY_URL or MAIL_PROXY_SECRET not configured');
  }

  await axios.post(
    proxyUrl,
    { to, subject, html },
    { headers: { 'x-mail-proxy-secret': secret } },
  );

  console.log(`[mailer] sent via proxy to=${to}`);
};
