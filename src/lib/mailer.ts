import axios from 'axios';

export const sendMail = async ({
  to,
  subject,
  html,
}: {
  to: string;
  subject: string;
  html: string;
}): Promise<void> => {
  const res = await axios.post(
    'https://api.brevo.com/v3/smtp/email',
    {
      sender: { name: 'Shiplane', email: process.env.SMTP_USER },
      to: [{ email: to }],
      subject,
      htmlContent: html,
    },
    {
      headers: {
        'api-key': process.env.BREVO_API_KEY,
        'Content-Type': 'application/json',
      },
    },
  );
  console.log(`[mailer] sent to=${to} subject="${subject}" messageId=${res.data.messageId}`);
};
