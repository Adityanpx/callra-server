import { User, IUser } from './user.model';
import { RefreshToken } from '../auth/refreshToken.model';
import { Subscription } from '../subscription/subscription.model';
import { uploadAvatar, deleteFile, StorageKeys } from '../../utils/storage';
import { AppError, Errors } from '../../utils/AppError';
import stripe from '../../config/stripe';

// ─── GET PROFILE ──────────────────────────────────────────────────────────
export const getProfile = async (userId: string): Promise<IUser> => {
  const user = await User.findById(userId);
  if (!user) throw Errors.NOT_FOUND('User');
  return user;
};

// ─── UPDATE PROFILE ───────────────────────────────────────────────────────
export const updateProfile = async (
  userId: string,
  updates: { fullName?: string }
): Promise<IUser> => {
  const user = await User.findByIdAndUpdate(
    userId,
    { $set: updates },
    { new: true, runValidators: true }
  );
  if (!user) throw Errors.NOT_FOUND('User');
  return user;
};

// ─── CHANGE PASSWORD ──────────────────────────────────────────────────────
export const changePassword = async (
  userId: string,
  currentPassword: string,
  newPassword: string
): Promise<void> => {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user) throw Errors.NOT_FOUND('User');

  const isMatch = await user.comparePassword(currentPassword);
  if (!isMatch) {
    throw new AppError('Current password is incorrect', 401, 'INVALID_CREDENTIALS');
  }

  // Pre-save hook will hash newPassword
  user.passwordHash = newPassword;
  await user.save();

  // Invalidate all refresh tokens (force re-login everywhere)
  await RefreshToken.deleteMany({ userId });
};

// ─── UPLOAD AVATAR ────────────────────────────────────────────────────────
export const uploadUserAvatar = async (
  userId: string,
  fileBuffer: Buffer
): Promise<string> => {
  const avatarUrl = await uploadAvatar(userId, fileBuffer);
  await User.findByIdAndUpdate(userId, { avatar: avatarUrl });
  return avatarUrl;
};

// ─── DELETE AVATAR ────────────────────────────────────────────────────────
export const deleteUserAvatar = async (userId: string): Promise<void> => {
  await deleteFile(StorageKeys.avatar(userId)).catch(() => {});
  await User.findByIdAndUpdate(userId, { avatar: null });
};

// ─── REGISTER FCM TOKEN ───────────────────────────────────────────────────
export const registerFcmToken = async (userId: string, token: string): Promise<void> => {
  await User.findByIdAndUpdate(userId, {
    $addToSet: { fcmTokens: token }, // addToSet prevents duplicates
  });
};

// ─── REMOVE FCM TOKEN ─────────────────────────────────────────────────────
export const removeFcmToken = async (userId: string, token: string): Promise<void> => {
  await User.findByIdAndUpdate(userId, {
    $pull: { fcmTokens: token },
  });
};

// ─── REQUEST ACCOUNT DELETION ─────────────────────────────────────────────
export const requestAccountDeletion = async (userId: string, password: string): Promise<void> => {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user) throw Errors.NOT_FOUND('User');

  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    throw new AppError('Incorrect password', 401, 'INVALID_CREDENTIALS');
  }

  // Cancel Stripe subscription if active
  const subscription = await Subscription.findOne({ userId });
  if (subscription?.stripeSubscriptionId) {
    await stripe.subscriptions
      .cancel(subscription.stripeSubscriptionId)
      .catch((err) => console.error('Failed to cancel Stripe subscription:', err));
  }

  // Soft delete — mark as inactive/banned, mangle email to free it for re-registration
  await User.findByIdAndUpdate(userId, {
    isActive: false,
    isBanned: true,
    banReason: 'Account deleted by user',
    email: `deleted_${userId}_${user.email}`,
    fcmTokens: [],
  });

  // Invalidate all sessions
  await RefreshToken.deleteMany({ userId });
};
