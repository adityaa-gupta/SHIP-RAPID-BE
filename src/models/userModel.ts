import mongoose, { Schema, Document } from 'mongoose';
import { ROLES, Role } from '../constants/roles';
import { STATUS, UserStatus } from '../constants/status';
import { DELIVERY_TYPES, type DeliveryType } from '../constants/deliveryTypes';

export interface IUser extends Document {
  email: string;
  passwordHash: string;
  name: string | null;
  mobile: string | null;
  role: Role;
  adminRoleId: mongoose.Types.ObjectId | null;   // set only when role = staff
  status: UserStatus;
  lastLoginAt: Date | null;
  passwordResetToken: string | null;
  passwordResetExpiry: Date | null;
  inviteToken: string | null;
  inviteTokenExpiry: Date | null;
  deliveryType: 'manual' | 'auto';
  assignedDeliveryPartnerId: mongoose.Types.ObjectId | null;
  rateCardAssignments: Partial<Record<DeliveryType, mongoose.Types.ObjectId | null>>;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      default: '',
    },
    name: {
      type: String,
      trim: true,
      default: null,
    },
    mobile: {
      type: String,
      trim: true,
      default: null,
    },
    role: {
      type: String,
      enum: Object.values(ROLES),
      default: ROLES.END_CLIENT,
      required: true,
    },
    adminRoleId: {
      type: Schema.Types.ObjectId,
      ref: 'AdminRole',
      default: null,
    },
    status: {
      type: String,
      enum: Object.values(STATUS),
      default: STATUS.PENDING,
      required: true,
    },
    lastLoginAt: {
      type: Date,
      default: null,
    },
    passwordResetToken: {
      type: String,
      default: null,
    },
    passwordResetExpiry: {
      type: Date,
      default: null,
    },
    inviteToken: {
      type: String,
      default: null,
    },
    inviteTokenExpiry: {
      type: Date,
      default: null,
    },
    deliveryType: {
      type: String,
      enum: ['manual', 'auto'],
      default: 'manual',
    },
    assignedDeliveryPartnerId: {
      type: Schema.Types.ObjectId,
      ref: 'DeliveryPartner',
      default: null,
    },
    rateCardAssignments: {
      type: Schema.Types.Mixed,
      default: {},
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

// Team list and "is this role in use?"
userSchema.index({ role: 1, adminRoleId: 1 });

export const User = mongoose.model<IUser>('User', userSchema);
