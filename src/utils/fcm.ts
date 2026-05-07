import { fcmMessaging } from '../config/firebase';
import { Message, MulticastMessage } from 'firebase-admin/messaging';

// ─── CORE SENDER ───────────────────────────────────────────────────────────

const sendToTokens = async (
  tokens: string[],
  notification: { title: string; body: string },
  data?: Record<string, string>
): Promise<void> => {
  if (!tokens || tokens.length === 0) return;

  const uniqueTokens = [...new Set(tokens)];

  // FCM multicast supports max 500 tokens per call — chunk if needed
  const chunks: string[][] = [];
  for (let i = 0; i < uniqueTokens.length; i += 500) {
    chunks.push(uniqueTokens.slice(i, i + 500));
  }

  for (const chunk of chunks) {
    const message: MulticastMessage = {
      tokens: chunk,
      notification,
      data: data ?? {},
      android: {
        priority: 'high',
        notification: {
          channelId: 'callra_default',
          priority: 'high',
        },
      },
      apns: {
        payload: {
          aps: {
            alert: { title: notification.title, body: notification.body },
            sound: 'default',
            badge: 1,
          },
        },
      },
    };

    try {
      const response = await fcmMessaging.sendEachForMulticast(message);
      if (response.failureCount > 0) {
        console.warn(`[FCM] ${response.failureCount} notifications failed`);
      }
    } catch (error) {
      console.error('[FCM] Send failed:', error);
    }
  }
};

// High priority — wakes device screen (incoming call)
const sendHighPriorityToTokens = async (
  tokens: string[],
  notification: { title: string; body: string },
  data?: Record<string, string>
): Promise<void> => {
  if (!tokens || tokens.length === 0) return;

  const uniqueTokens = [...new Set(tokens)];

  for (const token of uniqueTokens) {
    const message: Message = {
      token,
      notification,
      data: data ?? {},
      android: {
        priority: 'high',
        notification: {
          channelId: 'callra_incoming_call',
          priority: 'max',
          defaultVibrateTimings: true,
          defaultSound: true,
        },
      },
      apns: {
        headers: { 'apns-priority': '10', 'apns-push-type': 'voip' },
        payload: {
          aps: {
            alert: { title: notification.title, body: notification.body },
            sound: 'default',
            'content-available': 1,
          },
        },
      },
    };

    try {
      await fcmMessaging.send(message);
    } catch (error) {
      console.error('[FCM] High priority send failed:', error);
    }
  }
};

// ─── NOTIFICATION TYPES ────────────────────────────────────────────────────

export const notifyIncomingCall = async (
  tokens: string[],
  from: string,
  callId: string
): Promise<void> => {
  await sendHighPriorityToTokens(
    tokens,
    { title: 'Incoming Call', body: `Call from ${from}` },
    { type: 'INCOMING_CALL', callId, from }
  );
};

export const notifyMissedCall = async (
  tokens: string[],
  from: string,
  callId: string
): Promise<void> => {
  await sendToTokens(
    tokens,
    { title: 'Missed Call', body: `You missed a call from ${from}` },
    { type: 'MISSED_CALL', callId, from }
  );
};

export const notifyNewSms = async (
  tokens: string[],
  from: string,
  preview: string,
  smsId: string
): Promise<void> => {
  const truncated = preview.length > 60 ? preview.substring(0, 60) + '...' : preview;
  await sendToTokens(
    tokens,
    { title: 'New Message', body: `${from}: ${truncated}` },
    { type: 'NEW_SMS', smsId, from }
  );
};

export const notifyNewVoicemail = async (
  tokens: string[],
  from: string,
  duration: number,
  voicemailId: string
): Promise<void> => {
  await sendToTokens(
    tokens,
    { title: 'New Voicemail', body: `Voicemail from ${from} (${duration}s)` },
    { type: 'NEW_VOICEMAIL', voicemailId, from }
  );
};

export const notifyCallSummaryReady = async (
  tokens: string[],
  callId: string
): Promise<void> => {
  await sendToTokens(
    tokens,
    { title: 'Call Summary Ready', body: 'Your call summary is available' },
    { type: 'CALL_SUMMARY_READY', callId }
  );
};

export const notifyUsageAlert = async (
  tokens: string[],
  type: 'minutes' | 'sms',
  used: number,
  limit: number
): Promise<void> => {
  const percentage = Math.round((used / limit) * 100);
  const label = type === 'minutes' ? 'calling minutes' : 'SMS messages';
  await sendToTokens(
    tokens,
    {
      title: 'Usage Alert',
      body: `You've used ${percentage}% of your monthly ${label}`,
    },
    { type: 'USAGE_ALERT', usageType: type, used: String(used), limit: String(limit) }
  );
};

export const notifyPaymentFailed = async (tokens: string[]): Promise<void> => {
  await sendToTokens(
    tokens,
    {
      title: 'Payment Failed',
      body: 'Update your payment method to continue using Callra',
    },
    { type: 'PAYMENT_FAILED' }
  );
};

export const notifyTrialEnding = async (tokens: string[], daysLeft: number): Promise<void> => {
  await sendToTokens(
    tokens,
    {
      title: 'Trial Ending Soon',
      body: `Your free trial ends in ${daysLeft} day${daysLeft > 1 ? 's' : ''}`,
    },
    { type: 'TRIAL_ENDING', daysLeft: String(daysLeft) }
  );
};
