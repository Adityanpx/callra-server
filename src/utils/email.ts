import { Resend } from 'resend';
import { env } from '../config/env';

const resend = new Resend(env.RESEND_API_KEY);

const FROM = `${env.EMAIL_FROM_NAME} <${env.EMAIL_FROM}>`;

interface SendEmailOptions {
  to: string;
  subject: string;
  html: string;
}

const send = async (options: SendEmailOptions): Promise<void> => {
  try {
    await resend.emails.send({
      from: FROM,
      to: options.to,
      subject: options.subject,
      html: options.html,
    });
  } catch (error) {
    // Log but don't throw — email failure should not crash request
    console.error('Email send failed:', error);
  }
};

// ─── EMAIL TEMPLATES ────────────────────────────────────────

export const sendVerificationEmail = async (to: string, token: string): Promise<void> => {
  const verifyUrl = `${env.CLIENT_URL}/verify-email?token=${token}`;
  await send({
    to,
    subject: 'Verify your Callra account',
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
        <h2 style="color:#1B3A6B;">Welcome to Callra</h2>
        <p>Please verify your email address to activate your account.</p>
        <a href="${verifyUrl}" style="display:inline-block;background:#3A86FF;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:bold;">
          Verify Email
        </a>
        <p style="color:#6B7280;font-size:14px;margin-top:24px;">
          Link expires in 24 hours. If you didn't create an account, ignore this email.
        </p>
      </div>
    `,
  });
};

export const sendPasswordResetEmail = async (to: string, token: string): Promise<void> => {
  const resetUrl = `${env.CLIENT_URL}/reset-password?token=${token}`;
  await send({
    to,
    subject: 'Reset your Callra password',
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
        <h2 style="color:#1B3A6B;">Reset Your Password</h2>
        <p>Click the button below to reset your password. This link expires in 1 hour.</p>
        <a href="${resetUrl}" style="display:inline-block;background:#3A86FF;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:bold;">
          Reset Password
        </a>
        <p style="color:#6B7280;font-size:14px;margin-top:24px;">
          If you didn't request this, ignore this email — your password won't change.
        </p>
      </div>
    `,
  });
};

export const sendWelcomeEmail = async (to: string, name: string): Promise<void> => {
  await send({
    to,
    subject: 'Welcome to Callra — Your 7-day trial has started',
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
        <h2 style="color:#1B3A6B;">Welcome, ${name}!</h2>
        <p>Your 7-day free trial is now active. You have full access to all Callra features.</p>
        <ul style="color:#374151;">
          <li>500 outgoing minutes per month</li>
          <li>2 virtual phone numbers</li>
          <li>Call recording & AI summaries</li>
          <li>500 SMS per month</li>
        </ul>
        <p>After your trial, you'll be charged $19/month. Cancel anytime from Settings.</p>
        <a href="${env.CLIENT_URL}/dashboard" style="display:inline-block;background:#3A86FF;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:bold;">
          Go to Dashboard
        </a>
      </div>
    `,
  });
};

export const sendTrialEndingEmail = async (
  to: string,
  name: string,
  daysLeft: number
): Promise<void> => {
  await send({
    to,
    subject: `Your Callra trial ends in ${daysLeft} day${daysLeft > 1 ? 's' : ''}`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
        <h2 style="color:#1B3A6B;">Trial Ending Soon</h2>
        <p>Hi ${name}, your free trial ends in <strong>${daysLeft} day${daysLeft > 1 ? 's' : ''}</strong>.</p>
        <p>After that, you'll be automatically charged $19/month to continue using Callra.</p>
        <a href="${env.CLIENT_URL}/settings/billing" style="display:inline-block;background:#3A86FF;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:bold;">
          Manage Subscription
        </a>
      </div>
    `,
  });
};

export const sendPaymentFailedEmail = async (to: string, name: string): Promise<void> => {
  await send({
    to,
    subject: 'Payment failed — Update your payment method',
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
        <h2 style="color:#DC2626;">Payment Failed</h2>
        <p>Hi ${name}, we couldn't process your payment for Callra.</p>
        <p>Please update your payment method to continue using Callra without interruption.</p>
        <a href="${env.CLIENT_URL}/settings/billing" style="display:inline-block;background:#DC2626;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:bold;">
          Update Payment Method
        </a>
      </div>
    `,
  });
};

export const sendUsageLimitEmail = async (
  to: string,
  name: string,
  type: 'minutes' | 'sms',
  used: number,
  limit: number
): Promise<void> => {
  const percentage = Math.round((used / limit) * 100);
  await send({
    to,
    subject: `Callra ${type === 'minutes' ? 'Minutes' : 'SMS'} usage at ${percentage}%`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
        <h2 style="color:#D97706;">Usage Alert</h2>
        <p>Hi ${name}, you've used ${used} of your ${limit} monthly ${type === 'minutes' ? 'calling minutes' : 'SMS messages'} (${percentage}%).</p>
        <p>Your usage resets on your next billing date.</p>
        <a href="${env.CLIENT_URL}/analytics" style="display:inline-block;background:#3A86FF;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:bold;">
          View Usage
        </a>
      </div>
    `,
  });
};
