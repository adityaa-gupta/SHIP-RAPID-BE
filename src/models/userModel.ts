import mongoose, { Schema, Document } from 'mongoose';
import { ROLES, Role } from '../constants/roles';
import { STATUS, UserStatus } from '../constants/status';

export interface IUser extends Document {
  email: string;
  passwordHash: string;
  name: string | null;
  mobile: string | null;
  role: Role;
  status: UserStatus;
  lastLoginAt: Date | null;
  passwordResetToken: string | null;
  passwordResetExpiry: Date | null;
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
      required: true,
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
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

export const User = mongoose.model<IUser>('User', userSchema);
