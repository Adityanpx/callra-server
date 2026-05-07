import { Request, Response } from 'express';
import { Contact } from './contact.model';
import { Call } from '../call/call.model';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendSuccess, sendCreated, sendPaginated } from '../../utils/response';
import { Errors } from '../../utils/AppError';
import { z } from 'zod';

const PhoneNumberSchema = z.object({
  number: z.string().regex(/^\+[1-9]\d{7,14}$/, 'Must be E.164 format'),
  label: z.enum(['mobile', 'work', 'home', 'other']).default('mobile'),
});

const ContactBodySchema = z.object({
  name: z.string().trim().min(1).max(100),
  phoneNumbers: z.array(PhoneNumberSchema).min(1).max(5),
  email: z.string().email().optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
  tags: z.array(z.string()).max(10).optional(),
});

// ─── GET /contacts ────────────────────────────────────────────────────────
export const listContacts = asyncHandler(async (req: Request, res: Response) => {
  const schema = z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(50),
    search: z.string().optional(),
    favoritesOnly: z.coerce.boolean().default(false),
  });
  const { page, limit, search, favoritesOnly } = schema.parse(req.query);
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = { userId: req.user!.userId };
  if (favoritesOnly) filter['isFavorite'] = true;
  if (search) {
    filter['$or'] = [
      { name: { $regex: search, $options: 'i' } },
      { 'phoneNumbers.number': { $regex: search, $options: 'i' } },
      { email: { $regex: search, $options: 'i' } },
    ];
  }

  const [contacts, total] = await Promise.all([
    Contact.find(filter).sort({ isFavorite: -1, name: 1 }).skip(skip).limit(limit),
    Contact.countDocuments(filter),
  ]);

  sendPaginated(res, contacts, { page, limit, total });
});

// ─── GET /contacts/favorites ──────────────────────────────────────────────
export const getFavorites = asyncHandler(async (req: Request, res: Response) => {
  const contacts = await Contact.find({
    userId: req.user!.userId,
    isFavorite: true,
  }).sort({ name: 1 });
  sendSuccess(res, { contacts });
});

// ─── POST /contacts ───────────────────────────────────────────────────────
export const createContact = asyncHandler(async (req: Request, res: Response) => {
  const data = ContactBodySchema.parse(req.body);
  const contact = await Contact.create({
    userId: req.user!.userId,
    ...data,
  });
  sendCreated(res, { contact });
});

// ─── GET /contacts/:id ────────────────────────────────────────────────────
export const getContact = asyncHandler(async (req: Request, res: Response) => {
  const contact = await Contact.findOne({ _id: req.params.id, userId: req.user!.userId });
  if (!contact) throw Errors.NOT_FOUND('Contact');

  const recentCalls = await Call.find({ contactId: contact._id })
    .sort({ createdAt: -1 })
    .limit(10)
    .select('direction from to status durationSeconds cost createdAt');

  sendSuccess(res, { contact, recentCalls });
});

// ─── PATCH /contacts/:id ──────────────────────────────────────────────────
export const updateContact = asyncHandler(async (req: Request, res: Response) => {
  const data = ContactBodySchema.partial().parse(req.body);
  const contact = await Contact.findOneAndUpdate(
    { _id: req.params.id, userId: req.user!.userId },
    { $set: data },
    { new: true, runValidators: true }
  );
  if (!contact) throw Errors.NOT_FOUND('Contact');
  sendSuccess(res, { contact }, 'Contact updated');
});

// ─── DELETE /contacts/:id ─────────────────────────────────────────────────
export const deleteContact = asyncHandler(async (req: Request, res: Response) => {
  const result = await Contact.deleteOne({ _id: req.params.id, userId: req.user!.userId });
  if (result.deletedCount === 0) throw Errors.NOT_FOUND('Contact');
  sendSuccess(res, { message: 'Contact deleted' });
});

// ─── PATCH /contacts/:id/favorite ─────────────────────────────────────────
export const toggleFavorite = asyncHandler(async (req: Request, res: Response) => {
  const contact = await Contact.findOne({ _id: req.params.id, userId: req.user!.userId });
  if (!contact) throw Errors.NOT_FOUND('Contact');
  contact.isFavorite = !contact.isFavorite;
  await contact.save();
  sendSuccess(res, { contact, isFavorite: contact.isFavorite });
});
