import { Resend } from 'resend';

const resend = new Resend(process.env.RESEND_API_KEY);

export const sendMail = async ({
  to,
  subject,
  html,
}: {
  to: string;
  subject: string;
  html: string;
}): Promise<void> => {
  const from = process.env.SMTP_FROM || 'Shiplane <onboarding@resend.dev>';
  const { data, error } = await resend.emails.send({ from, to, subject, html });
  if (error) throw new Error(error.message);
  console.log(`[mailer] sent to=${to} subject="${subject}" id=${data?.id}`);
};
