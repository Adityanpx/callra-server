import telnyxClient from '../../config/telnyx';
import { VirtualNumber, IVirtualNumber, IDndSchedule } from './number.model';
import { AppError, Errors } from '../../utils/AppError';
import { env } from '../../config/env';
import { uploadFile, StorageKeys } from '../../utils/storage';

const MAX_NUMBERS_PER_USER = 2;

// ─── SEARCH AVAILABLE NUMBERS ──────────────────────────────────────────────
export interface AvailableNumber {
  phoneNumber: string;
  locality?: string;
  region?: string;
  countryCode: string;
  type: string;
  monthlyRentalRate: string;
  features: string[];
}

export const searchAvailableNumbers = async (params: {
  countryCode: string;
  areaCode?: string;
  contains?: string;
  limit?: number;
}): Promise<AvailableNumber[]> => {
  const { countryCode, areaCode, contains, limit = 20 } = params;

  const response = await (telnyxClient as unknown as {
    availablePhoneNumbers: { list: (params: Record<string, unknown>) => Promise<{ data: unknown[] }> }
  }).availablePhoneNumbers.list({
    filter: {
      country_code: countryCode,
      ...(areaCode && { national_destination_code: areaCode }),
      ...(contains && { phone_number: { contains } }),
      limit,
      features: ['sms', 'voice'],
      best_effort: true,
    },
  });

  const data = response.data ?? [];

  return data.map((n: unknown) => {
    const num = n as Record<string, unknown>;
    return {
      phoneNumber: num['phone_number'] as string,
      locality: num['locality'] as string | undefined,
      region: num['region'] as string | undefined,
      countryCode: num['country_code'] as string,
      type: num['phone_number_type'] as string,
      monthlyRentalRate: (num['monthly_rental_rate'] as string) ?? '0.00',
      features: (num['features'] as Array<{ name: string }>)?.map((f) => f.name) ?? [],
    };
  });
};

// ─── PURCHASE & ASSIGN NUMBER ─────────────────────────────────────────────
export const purchaseNumber = async (
  userId: string,
  phoneNumber: string
): Promise<IVirtualNumber> => {
  const existingCount = await VirtualNumber.countDocuments({ userId, isActive: true });
  if (existingCount >= MAX_NUMBERS_PER_USER) {
    throw new AppError(
      `You can only have ${MAX_NUMBERS_PER_USER} virtual numbers on the Pro plan`,
      403,
      'NUMBER_LIMIT_REACHED'
    );
  }

  // Purchase from Telnyx
  const purchaseResponse = await (telnyxClient as unknown as {
    phoneNumbers: { create: (body: Record<string, unknown>) => Promise<{ data: Record<string, unknown> }> }
  }).phoneNumbers.create({
    phone_number: phoneNumber,
    connection_id: env.TELNYX_SIP_CONNECTION_ID,
  });

  const purchased = purchaseResponse.data;

  if (!purchased) {
    throw new AppError('Failed to purchase phone number from Telnyx', 500, 'TELNYX_ERROR');
  }

  const isPrimary = existingCount === 0;

  const virtualNumber = await VirtualNumber.create({
    userId,
    telnyxNumberId: purchased['id'] as string,
    phoneNumber: purchased['phone_number'] as string,
    countryCode: (purchased['country_code'] as string) ?? phoneNumber.substring(1, 3),
    numberType: (purchased['phone_number_type'] as string) ?? 'local',
    isPrimary,
    isActive: true,
    telnyxConnectionId: env.TELNYX_SIP_CONNECTION_ID,
    assignedAt: new Date(),
  });

  return virtualNumber;
};

// ─── LIST USER NUMBERS ────────────────────────────────────────────────────
export const listNumbers = async (userId: string): Promise<IVirtualNumber[]> => {
  return VirtualNumber.find({ userId, isActive: true }).sort({ isPrimary: -1, createdAt: 1 });
};

// ─── GET SINGLE NUMBER ────────────────────────────────────────────────────
export const getNumber = async (
  numberId: string,
  userId: string
): Promise<IVirtualNumber> => {
  const number = await VirtualNumber.findOne({ _id: numberId, userId, isActive: true });
  if (!number) throw Errors.NOT_FOUND('Virtual number');
  return number;
};

// ─── RELEASE NUMBER ───────────────────────────────────────────────────────
export const releaseNumber = async (numberId: string, userId: string): Promise<void> => {
  const number = await VirtualNumber.findOne({ _id: numberId, userId, isActive: true });
  if (!number) throw Errors.NOT_FOUND('Virtual number');

  // Release from Telnyx
  await (telnyxClient as unknown as {
    phoneNumbers: { del: (id: string) => Promise<unknown> }
  }).phoneNumbers.del(number.telnyxNumberId).catch((err: unknown) => {
    console.error('[Telnyx] Failed to release number:', err);
    // Continue — mark inactive in DB even if Telnyx call fails
  });

  number.isActive = false;
  number.releasedAt = new Date();
  await number.save();

  // If this was the primary number, promote the next one
  if (number.isPrimary) {
    const nextNumber = await VirtualNumber.findOne({ userId, isActive: true });
    if (nextNumber) {
      nextNumber.isPrimary = true;
      await nextNumber.save();
    }
  }
};

// ─── UPDATE CALL FORWARDING ───────────────────────────────────────────────
export const updateForwarding = async (
  numberId: string,
  userId: string,
  forwardTo: string | null,
  enabled: boolean
): Promise<IVirtualNumber> => {
  const number = await VirtualNumber.findOne({ _id: numberId, userId, isActive: true });
  if (!number) throw Errors.NOT_FOUND('Virtual number');

  if (forwardTo && !/^\+[1-9]\d{7,14}$/.test(forwardTo)) {
    throw new AppError('Forward-to number must be in E.164 format (+12025550123)', 422, 'VALIDATION_ERROR');
  }

  number.forwardTo = forwardTo ?? undefined;
  number.forwardEnabled = enabled && !!forwardTo;
  await number.save();

  return number;
};

// ─── UPDATE DND ───────────────────────────────────────────────────────────
export const updateDnd = async (
  numberId: string,
  userId: string,
  dndEnabled: boolean,
  schedule?: Partial<IDndSchedule>
): Promise<IVirtualNumber> => {
  const number = await VirtualNumber.findOne({ _id: numberId, userId, isActive: true });
  if (!number) throw Errors.NOT_FOUND('Virtual number');

  number.dndEnabled = dndEnabled;
  if (schedule) {
    number.dndSchedule = {
      ...number.dndSchedule,
      ...schedule,
    };
  }
  await number.save();

  return number;
};

// ─── SET PRIMARY NUMBER ───────────────────────────────────────────────────
export const setPrimaryNumber = async (
  numberId: string,
  userId: string
): Promise<IVirtualNumber> => {
  await VirtualNumber.updateMany({ userId }, { isPrimary: false });

  const number = await VirtualNumber.findOneAndUpdate(
    { _id: numberId, userId, isActive: true },
    { isPrimary: true },
    { new: true }
  );
  if (!number) throw Errors.NOT_FOUND('Virtual number');

  return number;
};

// ─── UPLOAD VOICEMAIL GREETING ────────────────────────────────────────────
export const uploadGreeting = async (
  numberId: string,
  userId: string,
  audioBuffer: Buffer
): Promise<IVirtualNumber> => {
  const number = await VirtualNumber.findOne({ _id: numberId, userId, isActive: true });
  if (!number) throw Errors.NOT_FOUND('Virtual number');

  const s3Key = StorageKeys.greeting(userId, numberId);
  await uploadFile({ key: s3Key, body: audioBuffer, contentType: 'audio/mpeg' });

  number.voicemailGreeting = s3Key;
  await number.save();

  return number;
};

// ─── CHECK DND ACTIVE RIGHT NOW ───────────────────────────────────────────
// Used by Telnyx webhook to decide whether to route to voicemail immediately
export const isDndActive = (number: IVirtualNumber): boolean => {
  if (!number.dndEnabled) return false;
  if (!number.dndSchedule.enabled) return true; // DND enabled but no schedule = always DND

  const now = new Date();
  const tz = number.dndSchedule.timezone;

  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const currentTime = formatter.format(now); // e.g. '22:30'

  const { startTime, endTime } = number.dndSchedule;

  // Handle overnight schedules (e.g. 22:00 to 08:00)
  if (startTime > endTime) {
    return currentTime >= startTime || currentTime < endTime;
  }
  return currentTime >= startTime && currentTime < endTime;
};

// ─── GET NUMBER BY PHONE NUMBER (used by webhook) ─────────────────────────
export const getNumberByPhone = async (phoneNumber: string): Promise<IVirtualNumber | null> => {
  return VirtualNumber.findOne({ phoneNumber, isActive: true });
};
