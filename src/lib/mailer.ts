import nodemailer from 'nodemailer';

const transporter = nodemailer.createTransport({
  host: 'smtp.gmail.com',
  port: 587,
  secure: false,
  requireTLS: true,
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  pool: true,
  maxConnections: 3,
  maxMessages: 100,
  connectionTimeout: 10_000,
  greetingTimeout:   10_000,
  socketTimeout:     20_000,
  tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
});

export const initMailer = async () => {
  try {
    await transporter.verify();
    console.log('[mailer] SMTP ready');
  } catch (err) {
    console.error('[mailer] SMTP not ready', err);
  }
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
  console.log(`[mailer] attempting send to=${to} from=${process.env.SMTP_USER}`);
  try {
    const info = await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to,
      subject,
      html,
    });
    console.log(`[mailer] sent to=${to} messageId=${info.messageId}`);
  } catch (err) {
    console.error('[mailer] FAILED', err);
    throw err;
  }
};
