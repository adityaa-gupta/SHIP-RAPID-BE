import nodemailer from 'nodemailer';

const transporter = nodemailer.createTransport({
  host: 'smtp.gmail.com',
  port: 465,
  secure: true,
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  connectionTimeout: 10_000,
  greetingTimeout:   10_000,
  socketTimeout:     15_000,
  logger: true,
  debug:  true,
});

transporter.verify()
  .then(() => console.log('[mailer] ready'))
  .catch((err) => console.error('[mailer] verify failed', err));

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
