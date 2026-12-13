import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";

// Amazon SES, called directly with the EC2 instance role in production
// (or AWS_PROFILE locally). SES_FROM must be a verified identity.
const SES_REGION = process.env.SES_REGION || "ap-southeast-2";

const ses = new SESv2Client({ region: SES_REGION });

export const initMailer = () => {
  console.log(`[mailer] ready (ses region=${SES_REGION} from=${process.env.SES_FROM ?? "unset"})`);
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
  const from = process.env.SES_FROM;
  if (!from) {
    throw new Error("[mailer] SES_FROM not configured");
  }

  await ses.send(
    new SendEmailCommand({
      FromEmailAddress: from,
      Destination: { ToAddresses: [to] },
      Content: {
        Simple: {
          Subject: { Data: subject, Charset: "UTF-8" },
          Body: { Html: { Data: html, Charset: "UTF-8" } },
        },
      },
    }),
  );

  console.log(`[mailer] sent via ses to=${to}`);
};
