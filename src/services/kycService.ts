import { FilterQuery } from 'mongoose';
import { ParsedQs } from 'qs';
import { Kyc, IKyc } from '../models/kycModel';
import { User } from '../models/userModel';
import { AppError } from '../lib/AppError';
import { DOC_LABELS, REQUIRED_DOCS, BusinessType } from '../constants/kyc';
import { PaginationMeta } from '../lib/QueryBuilder';

const BASE_URL = process.env.BASE_URL || `http://localhost:${process.env.PORT ?? 4000}`;

const toArray = (val: unknown): string[] => {
  if (!val) return [];
  if (Array.isArray(val)) return (val as string[]).filter(Boolean);
  if (typeof val === 'string' && val.trim()) return [val.trim()];
  return [];
};

const buildFileUrl = (filePath: string) => `${BASE_URL}/${filePath.replace(/\\/g, '/')}`;

export const submitKyc = async (
  userId: string,
  body: Record<string, unknown>,
  files: Express.Multer.File[],
) => {
  const user = await User.findById(userId);
  if (!user) throw AppError.notFound('User');
  if (!user.name || !user.mobile) {
    throw AppError.badRequest(
      'Please set your name and mobile number in Profile before submitting KYC.',
    );
  }

  const existing = await Kyc.findOne({ endClientId: userId, deletedAt: null });
  if (existing?.status === 'approved') {
    throw new AppError('KYC_ALREADY_APPROVED', 'Your KYC has already been approved.', 400);
  }

  const businessType = body.businessType as BusinessType;
  const requiredTypes = REQUIRED_DOCS[businessType] ?? [];

  // Map incoming files — extra_N fields use their label from extraLabel_N
  const newDocs = files.map((file) => {
    const isExtra = file.fieldname.startsWith('extra_');
    const idx = isExtra ? file.fieldname.split('_')[1] : null;
    return {
      type: isExtra ? 'other' : file.fieldname,
      label: isExtra
        ? (String(body[`extraLabel_${idx}`] || file.originalname))
        : (DOC_LABELS[file.fieldname] || file.fieldname),
      filePath: file.path.replace(/\\/g, '/'),
      originalName: file.originalname,
      mimeType: file.mimetype,
      uploadedAt: new Date(),
    };
  });

  const newDocTypes = new Set(newDocs.filter((d) => d.type !== 'other').map((d) => d.type));

  // Keep existing docs not being replaced
  const keptDocs = (existing?.documents ?? []).filter(
    (d) => d.type === 'other' || !newDocTypes.has(d.type),
  );

  const mergedDocs = [...keptDocs, ...newDocs];

  // Check all required docs are covered (new + kept)
  const coveredTypes = new Set(mergedDocs.filter((d) => d.type !== 'other').map((d) => d.type));
  const missing = requiredTypes.filter((t) => !coveredTypes.has(t));
  if (missing.length > 0) {
    const missingLabels = missing.map((t) => DOC_LABELS[t] || t).join(', ');
    throw AppError.badRequest(`Missing required documents: ${missingLabels}`);
  }

  const kyc = await Kyc.findOneAndUpdate(
    { endClientId: userId },
    {
      $set: {
        endClientId: userId,
        email: user.email,
        name: user.name,
        mobile: user.mobile,
        alternateEmails: toArray(body.alternateEmails),
        alternateMobiles: toArray(body.alternateMobiles),
        address: {
          line1: body.addressLine1 as string,
          line2: (body.addressLine2 as string) || undefined,
          city: body.addressCity as string,
          state: body.addressState as string,
          pincode: body.addressPincode as string,
          country: (body.addressCountry as string) || 'India',
        },
        businessName: body.businessName as string,
        businessType,
        gstin: (body.gstin as string) || undefined,
        pan: body.pan as string,
        aadhaarLast4: body.aadhaarLast4 as string,
        tan: (body.tan as string) || undefined,
        iec: (body.iec as string) || undefined,
        adCode: (body.adCode as string) || undefined,
        bankAccountNumber: body.bankAccountNumber as string,
        bankIfsc: body.bankIfsc as string,
        bankName: body.bankName as string,
        documents: mergedDocs,
        status: 'submitted',
        reviewNote: undefined,
        reviewedBy: undefined,
        reviewedAt: undefined,
        submittedAt: new Date(),
        deletedAt: null,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );

  return kyc;
};

export const getMyKyc = async (userId: string): Promise<IKyc | null> => {
  return Kyc.findOne({ endClientId: userId, deletedAt: null });
};

export const listKyc = async (
  query: ParsedQs,
): Promise<{ data: IKyc[]; meta: PaginationMeta }> => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const filter: FilterQuery<IKyc> = { deletedAt: null };
  if (query.status) filter.status = query.status;
  if (query.search && typeof query.search === 'string') {
    filter.$or = [
      { email: { $regex: query.search, $options: 'i' } },
      { businessName: { $regex: query.search, $options: 'i' } },
      { name: { $regex: query.search, $options: 'i' } },
    ];
  }

  const [data, total] = await Promise.all([
    Kyc.find(filter)
      .select('endClientId email name businessName businessType status submittedAt')
      .sort('-submittedAt')
      .skip(skip)
      .limit(limit),
    Kyc.countDocuments(filter),
  ]);

  return { data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
};

export const getKycById = async (kycId: string): Promise<IKyc & { documentUrls: Record<string, string> }> => {
  const kyc = await Kyc.findById(kycId);
  if (!kyc || kyc.deletedAt) throw AppError.notFound('KYC');

  const documentUrls: Record<string, string> = {};
  kyc.documents.forEach((doc, i) => {
    documentUrls[`${doc.type}_${i}`] = buildFileUrl(doc.filePath);
  });

  return Object.assign(kyc, { documentUrls });
};

export const reviewKyc = async (
  kycId: string,
  adminId: string,
  payload: { status: 'approved' | 'rejected' | 'on_hold'; reviewNote?: string },
): Promise<IKyc> => {
  const kyc = await Kyc.findById(kycId);
  if (!kyc || kyc.deletedAt) throw AppError.notFound('KYC');

  kyc.status = payload.status;
  kyc.reviewNote = payload.reviewNote;
  kyc.reviewedBy = adminId as unknown as IKyc['reviewedBy'];
  kyc.reviewedAt = new Date();
  await kyc.save();

  if (payload.status === 'approved') {
    await User.findByIdAndUpdate(kyc.endClientId, { status: 'approved' });
  } else {
    await User.findByIdAndUpdate(kyc.endClientId, { status: 'pending' });
  }

  return kyc;
};
