import { z } from 'zod';
import { Request, Response, NextFunction } from 'express';

// ─── Schemas ───────────────────────────────────────────────────────────────

export const RegisterSchema = z.object({
  fullName: z
    .string({ required_error: 'Full name is required' })
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(100, 'Full name cannot exceed 100 characters'),
  email: z
    .string({ required_error: 'Email is required' })
    .email('Please enter a valid email address')
    .toLowerCase(),
  password: z
    .string({ required_error: 'Password is required' })
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password cannot exceed 128 characters')
    .regex(
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/,
      'Password must contain at least one uppercase letter, one lowercase letter, and one number'
    ),
});

export const LoginSchema = z.object({
  email: z.string({ required_error: 'Email is required' }).email().toLowerCase(),
  password: z.string({ required_error: 'Password is required' }).min(1),
});

export const VerifyEmailSchema = z.object({
  token: z.string({ required_error: 'Verification token is required' }).min(1),
});

export const ForgotPasswordSchema = z.object({
  email: z.string({ required_error: 'Email is required' }).email().toLowerCase(),
});

export const ResetPasswordSchema = z.object({
  token: z.string({ required_error: 'Reset token is required' }).min(1),
  password: z
    .string({ required_error: 'Password is required' })
    .min(8, 'Password must be at least 8 characters')
    .max(128)
    .regex(
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/,
      'Password must contain at least one uppercase letter, one lowercase letter, and one number'
    ),
});

export const TwoFAValidateSchema = z.object({
  token: z
    .string({ required_error: 'Verification code is required' })
    .length(6, '2FA code must be 6 digits'),
  tempToken: z.string({ required_error: 'Temporary token is required' }).min(1),
});

export const TwoFAVerifySchema = z.object({
  token: z
    .string({ required_error: 'Verification code is required' })
    .length(6, '2FA code must be 6 digits'),
});

export const TwoFADisableSchema = z.object({
  password: z.string({ required_error: 'Password is required' }).min(1),
  token: z.string({ required_error: '2FA code is required' }).length(6),
});

// ─── Validation middleware factory ─────────────────────────────────────────

export const validate =
  (schema: z.ZodSchema) =>
  (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      res.status(422).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: result.error.errors.map((e) => e.message).join(', '),
          details: result.error.errors,
        },
      });
      return;
    }
    req.body = result.data; // Replace with parsed + coerced data
    next();
  };
