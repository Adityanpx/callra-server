import telnyxClient from '../../config/telnyx';
import { SmsMessage, SmsTemplate, ISmsMessage, ISmsTemplate } from './sms.model';
import { VirtualNumber } from '../number/number.model';
import { Contact } from '../contact/contact.model';
import { incrementSmsUsed } from '../subscription/subscription.service';
import { AppError, Errors } from '../../utils/AppError';

// ─── SEND SMS ─────────────────────────────────────────────────────────────
export const sendSms = async (
  userId: string,
  virtualNumberId: string,
  to: string,
  body: string
): Promise<ISmsMessage> => {
  const virtualNumber = await VirtualNumber.findOne({
    _id: virtualNumberId,
    userId,
    isActive: true,
  });
  if (!virtualNumber) throw Errors.NOT_FOUND('Virtual number');

  if (!/^\+[1-9]\d{7,14}$/.test(to)) {
    throw new AppError('Destination must be E.164 format (+12025550123)', 422, 'VALIDATION_ERROR');
  }

  // Send via Telnyx Messaging API
  const response = await (telnyxClient as unknown as {
    messages: { create: (body: Record<string, unknown>) => Promise<{ data: Record<string, unknown> }> }
  }).messages.create({
    from: virtualNumber.phoneNumber,
    to,
    text: body,
  });

  const msgData = response.data;

  // Try to match contact
  const contact = await Contact.findOne({
    userId,
    'phoneNumbers.number': to,
  });

  const sms = await SmsMessage.create({
    userId,
    virtualNumberId,
    telnyxMessageId: msgData['id'] as string,
    direction: 'outbound',
    from: virtualNumber.phoneNumber,
    to,
    body,
    status: 'queued',
    segmentCount: Math.ceil(body.length / 160),
    contactId: contact?._id ?? null,
  });

  // Increment usage counter
  await incrementSmsUsed(userId);

  return sms;
};

// ─── GET SMS HISTORY ──────────────────────────────────────────────────────
export const getSmsHistory = async (
  userId: string,
  options: { page: number; limit: number }
): Promise<{ messages: ISmsMessage[]; total: number }> => {
  const { page, limit } = options;
  const skip = (page - 1) * limit;

  const [messages, total] = await Promise.all([
    SmsMessage.find({ userId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('virtualNumberId', 'phoneNumber')
      .populate('contactId', 'name'),
    SmsMessage.countDocuments({ userId }),
  ]);

  return { messages, total };
};

// ─── GET CONVERSATION THREAD ───────────────────────────────────────────────
export const getThread = async (
  userId: string,
  withNumber: string,
  options: { page: number; limit: number }
): Promise<{ messages: ISmsMessage[]; total: number }> => {
  const { page, limit } = options;
  const skip = (page - 1) * limit;

  const filter = {
    userId,
    $or: [{ from: withNumber }, { to: withNumber }],
  };

  const [messages, total] = await Promise.all([
    SmsMessage.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('virtualNumberId', 'phoneNumber'),
    SmsMessage.countDocuments(filter),
  ]);

  return { messages, total };
};

// ─── DELETE SMS ───────────────────────────────────────────────────────────
export const deleteSms = async (smsId: string, userId: string): Promise<void> => {
  const result = await SmsMessage.deleteOne({ _id: smsId, userId });
  if (result.deletedCount === 0) throw Errors.NOT_FOUND('SMS message');
};

// ─── SMS TEMPLATES ────────────────────────────────────────────────────────
export const getTemplates = async (userId: string): Promise<ISmsTemplate[]> => {
  return SmsTemplate.find({ userId }).sort({ createdAt: -1 });
};

export const createTemplate = async (
  userId: string,
  name: string,
  body: string
): Promise<ISmsTemplate> => {
  const count = await SmsTemplate.countDocuments({ userId });
  if (count >= 20) {
    throw new AppError('Maximum 20 SMS templates allowed', 400, 'TEMPLATE_LIMIT');
  }
  return SmsTemplate.create({ userId, name, body });
};

export const deleteTemplate = async (templateId: string, userId: string): Promise<void> => {
  const result = await SmsTemplate.deleteOne({ _id: templateId, userId });
  if (result.deletedCount === 0) throw Errors.NOT_FOUND('Template');
};
