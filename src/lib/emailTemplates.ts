interface EmailTemplate {
  subject: string;
  html: string;
}

export const templates = {
  userRegistered: (): EmailTemplate => ({
    subject: 'Welcome to Shiplane — Complete your KYC to get started',
    html: `
      <div style="font-family:sans-serif;max-width:560px;margin:auto;padding:32px;color:#111827">
        <h2 style="color:#4F46E5;margin-bottom:8px">Welcome to Shiplane</h2>
        <p>Your account has been created successfully.</p>
        <p>To start placing orders, please complete your <strong>KYC verification</strong>.
        Log in and go to <em>KYC Verification</em> in your dashboard.</p>
        <p>Our team reviews submissions within 24 hours.</p>
        <p style="margin-top:32px;color:#6B7280;font-size:14px">— Team Shiplane</p>
      </div>
    `,
  }),

  kycApproved: (name: string): EmailTemplate => ({
    subject: 'Your KYC is approved — You can now place orders',
    html: `
      <div style="font-family:sans-serif;max-width:560px;margin:auto;padding:32px;color:#111827">
        <h2 style="color:#059669;margin-bottom:8px">KYC Approved ✓</h2>
        <p>Hi ${name},</p>
        <p>Your KYC has been verified and your account is now <strong>active</strong>.</p>
        <p>You can log in and start placing shipment orders right away.</p>
        <p style="margin-top:32px;color:#6B7280;font-size:14px">— Team Shiplane</p>
      </div>
    `,
  }),

  kycRejected: (name: string, reviewNote: string): EmailTemplate => ({
    subject: 'Action required — Your KYC submission needs correction',
    html: `
      <div style="font-family:sans-serif;max-width:560px;margin:auto;padding:32px;color:#111827">
        <h2 style="color:#DC2626;margin-bottom:8px">KYC Rejected</h2>
        <p>Hi ${name},</p>
        <p>Unfortunately we were unable to approve your KYC submission.</p>
        <div style="background:#FEF2F2;border-left:4px solid #DC2626;padding:12px 16px;border-radius:4px;margin:16px 0">
          <strong>Reason:</strong> ${reviewNote}
        </div>
        <p>Please log in, update your details and documents, and resubmit.
        Our team will review your updated submission within 24 hours.</p>
        <p style="margin-top:32px;color:#6B7280;font-size:14px">— Team Shiplane</p>
      </div>
    `,
  }),

  forgotPassword: (name: string, resetUrl: string): EmailTemplate => ({
    subject: 'Reset your Shiplane password',
    html: `
      <div style="font-family:sans-serif;max-width:560px;margin:auto;padding:32px;color:#111827">
        <h2 style="color:#4F46E5;margin-bottom:8px">Reset your password</h2>
        <p>Hi ${name || 'there'},</p>
        <p>We received a request to reset the password for your Shiplane account.</p>
        <p>Click the button below to set a new password. This link expires in <strong>30 minutes</strong>.</p>
        <div style="text-align:center;margin:32px 0">
          <a href="${resetUrl}" style="background:#4F46E5;color:#fff;padding:12px 28px;border-radius:6px;text-decoration:none;font-weight:600;display:inline-block">
            Reset Password
          </a>
        </div>
        <p style="font-size:13px;color:#6B7280">If you didn't request a password reset, you can safely ignore this email. Your password will not change.</p>
        <p style="font-size:12px;color:#9CA3AF;word-break:break-all">Or copy this link: ${resetUrl}</p>
        <p style="margin-top:32px;color:#6B7280;font-size:14px">— Team Shiplane</p>
      </div>
    `,
  }),

  kycOnHold: (name: string, reviewNote: string): EmailTemplate => ({
    subject: 'Your KYC is under further review',
    html: `
      <div style="font-family:sans-serif;max-width:560px;margin:auto;padding:32px;color:#111827">
        <h2 style="color:#D97706;margin-bottom:8px">KYC On Hold</h2>
        <p>Hi ${name},</p>
        <p>Your KYC submission is currently on hold while we verify some details.</p>
        <div style="background:#FFFBEB;border-left:4px solid #D97706;padding:12px 16px;border-radius:4px;margin:16px 0">
          <strong>Note from our team:</strong> ${reviewNote}
        </div>
        <p>We'll update you once the review is complete. If you have questions, reply to this email.</p>
        <p style="margin-top:32px;color:#6B7280;font-size:14px">— Team Shiplane</p>
      </div>
    `,
  }),
};
