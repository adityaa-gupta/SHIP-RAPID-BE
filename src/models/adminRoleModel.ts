import mongoose, { Schema, Document } from 'mongoose';
import { ALL_PERMISSIONS, type Permission } from '../constants/permissions';

export interface IAdminRole extends Document {
  name: string;
  nameKey: string;          // lower-cased name, for case-insensitive uniqueness
  description: string;
  permissions: Permission[];
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const adminRoleSchema = new Schema<IAdminRole>(
  {
    name:        { type: String, required: true, trim: true },
    nameKey:     { type: String, required: true },
    description: { type: String, trim: true, default: '' },
    permissions: { type: [{ type: String, enum: ALL_PERMISSIONS }], default: [] },
    deletedAt:   { type: Date, default: null },
  },
  { timestamps: true },
);

// A deleted role's name can be used again.
adminRoleSchema.index({ nameKey: 1 }, { unique: true, partialFilterExpression: { deletedAt: null } });

export const AdminRole = mongoose.model<IAdminRole>('AdminRole', adminRoleSchema);
