interface EmailTemplate {
  subject: string;
  html: string;
}

// Shared card layout — orange header, white body, gray footer
function baseLayout(
  accentColor: string,
  heading: string,
  body: string,
): string {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#F5F5F5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif">
  <div style="padding:40px 16px">
    <div style="max-width:560px;margin:0 auto">

      <!-- Header -->
      <div style="background:#E8920A;border-radius:12px 12px 0 0;padding:24px 32px;text-align:center">
        <div style="font-size:22px;font-weight:700;color:#fff;letter-spacing:-0.3px">ShipRapid</div>
        <div style="margin:4px 0 0;font-size:11px;color:rgba(255,255,255,0.7);letter-spacing:2px;text-transform:uppercase"></div>
      </div>

      <!-- Card body -->
      <div style="background:#ffffff;border-radius:0 0 12px 12px;border:1px solid #E5E7EB;border-top:none;padding:36px 32px">
        <h1 style="margin:0 0 20px;font-size:20px;font-weight:600;color:${accentColor};line-height:1.3">${heading}</h1>
        ${body}
        <div style="border-top:1px solid #F3F4F6;margin:28px 0 16px"></div>
        <p style="margin:0;font-size:13px;color:#6B7280">— Team ShipRapid</p>
      </div>

      <!-- Footer -->
      <p style="text-align:center;margin:20px 0 0;font-size:12px;color:#9CA3AF;line-height:1.6">
        © 2026 ShipRapid · <br>
        You received this email because you have an account on ShipRapid.
      </p>

    </div>
  </div>
</body>
</html>`;
}

// Reusable CTA button
function ctaButton(href: string, label: string): string {
  return `
    <div style="text-align:center;margin:28px 0">
      <a href="${href}"
         style="display:inline-block;background:#E8920A;color:#ffffff;padding:13px 36px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:600;letter-spacing:0.2px">
        ${label}
      </a>
    </div>`;
}

// Reusable callout block
function callout(
  color: string,
  bg: string,
  label: string,
  message: string,
): string {
  return `
    <div style="background:${bg};border-left:4px solid ${color};border-radius:0 6px 6px 0;padding:12px 16px;margin:16px 0">
      <strong style="color:${color}">${label}:</strong>
      <span style="color:#374151"> ${message}</span>
    </div>`;
}

// Body text helper
function p(text: string): string {
  return `<p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.65">${text}</p>`;
}

const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const templates = {
  userRegistered: (): EmailTemplate => ({
    subject: "Welcome to ShipRapid — Complete your KYC to get started",
    html: baseLayout(
      "#E8920A",
      "Welcome to ShipRapid",
      `
        ${p("Your account has been created successfully. We're glad to have you on board.")}
        ${p("To start placing shipment orders, please complete your <strong>KYC verification</strong>. Log in to your dashboard and go to <em>KYC Verification</em> in the sidebar.")}
        ${callout("#D97706", "#FFFBEB", "Next step", "Submit your KYC documents. Our team reviews submissions within 24 hours.")}
      `,
    ),
  }),

  kycApproved: (name: string): EmailTemplate => ({
    subject: "KYC approved — Your ShipRapid account is now active",
    html: baseLayout(
      "#059669",
      "KYC Approved ✓",
      `
        ${p(`Hi ${name},`)}
        ${p("Great news! Your KYC has been verified and your account is now <strong>active</strong>.")}
        ${callout("#059669", "#F0FDF4", "You can now", "Log in and start creating shipment orders right away.")}
        ${p("If you have any questions, reply to this email and we'll be happy to help.")}
      `,
    ),
  }),

  kycRejected: (name: string, reviewNote: string): EmailTemplate => ({
    subject: "Action required — Your KYC submission needs correction",
    html: baseLayout(
      "#DC2626",
      "KYC Submission Rejected",
      `
        ${p(`Hi ${name},`)}
        ${p("Unfortunately we were unable to approve your KYC submission at this time.")}
        ${callout("#DC2626", "#FEF2F2", "Reason", reviewNote)}
        ${p("Please log in, update your details and documents, and resubmit. Our team will review your updated submission within 24 hours.")}
        ${p("If you believe this is an error or need assistance, simply reply to this email.")}
      `,
    ),
  }),

  kycOnHold: (name: string, reviewNote: string): EmailTemplate => ({
    subject: "Your KYC is under further review — ShipRapid",
    html: baseLayout(
      "#D97706",
      "KYC Submission On Hold",
      `
        ${p(`Hi ${name},`)}
        ${p("Your KYC submission is currently on hold while we verify some additional details.")}
        ${callout("#D97706", "#FFFBEB", "Note from our team", reviewNote)}
        ${p("We'll send you another email once the review is complete. If you have questions or want to provide more information, simply reply to this email.")}
      `,
    ),
  }),

  forgotPassword: (name: string, resetUrl: string): EmailTemplate => ({
    subject: "Reset your ShipRapid password",
    html: baseLayout(
      "#E8920A",
      "Reset your password",
      `
        ${p(`Hi ${name || "there"},`)}
        ${p("We received a request to reset the password for your ShipRapid account. Click the button below to set a new password.")}
        ${p("<strong>This link expires in 30 minutes.</strong>")}
        ${ctaButton(resetUrl, "Reset Password")}
        ${p('<span style="font-size:13px;color:#6B7280">If you didn\'t request a password reset, you can safely ignore this email — your password will not change.</span>')}
        <p style="margin:12px 0 0;font-size:12px;color:#9CA3AF;word-break:break-all">
          Or copy this link: <a href="${resetUrl}" style="color:#E8920A">${resetUrl}</a>
        </p>
      `,
    ),
  }),

  teamInvite: (name: string, roleName: string, inviteUrl: string): EmailTemplate => ({
    subject: "You've been added to the ShipRapid team — Set your password",
    html: baseLayout(
      "#E8920A",
      "Join the ShipRapid team",
      `
        ${p(`Hi ${escapeHtml(name)},`)}
        ${p(`You've been given access to the <strong>ShipRapid admin panel</strong> as <strong>${escapeHtml(roleName)}</strong>. Click the button below to set your password and sign in.`)}
        ${ctaButton(inviteUrl, "Set My Password")}
        ${p('<span style="font-size:13px;color:#6B7280">This link expires in <strong style="color:#374151">48 hours</strong>. If you didn\'t expect this, you can safely ignore this email.</span>')}
        <p style="margin:8px 0 0;font-size:12px;color:#9CA3AF;word-break:break-all">
          Or copy this link: <a href="${inviteUrl}" style="color:#E8920A">${inviteUrl}</a>
        </p>
      `,
    ),
  }),

  clientInvite: (name: string, inviteUrl: string): EmailTemplate => ({
    subject: "You've been invited to ShipRapid — Set up your account",
    html: baseLayout(
      "#E8920A",
      "You're invited to ShipRapid",
      `
        ${p(`Hi ${name},`)}
        ${p("Your account has been created on <strong>ShipRapid</strong>, a multi-carrier logistics management platform. Click the button below to set your password and get started.")}
        ${ctaButton(inviteUrl, "Set My Password")}
        ${p('<span style="font-size:13px;color:#6B7280">This link expires in <strong style="color:#374151">48 hours</strong>. If you didn\'t expect this invite, you can safely ignore this email — your account will remain inactive.</span>')}
        <p style="margin:8px 0 0;font-size:12px;color:#9CA3AF;word-break:break-all">
          Or copy this link: <a href="${inviteUrl}" style="color:#E8920A">${inviteUrl}</a>
        </p>
      `,
    ),
  }),
};
