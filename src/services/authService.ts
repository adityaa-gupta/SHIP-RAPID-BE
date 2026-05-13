import { User, IUser } from '../models/userModel';
import { hashPassword, comparePassword, generateTokens, Tokens } from '../helpers/authHelper';
import { ROLES } from '../constants/roles';
import { STATUS } from '../constants/status';
import { AppError } from '../lib/AppError';

interface PublicUser {
  id: string;
  email: string;
  name: string | null;
  mobile: string | null;
  role: string;
  status: string;
}

interface LoginResult {
  user: PublicUser;
  tokens: Tokens;
}

const toPublicUser = (user: IUser): PublicUser => ({
  id: String(user._id),
  email: user.email,
  name: user.name ?? null,
  mobile: user.mobile ?? null,
  role: user.role,
  status: user.status,
});

class AuthService {
  async registerUser(email: string, password: string): Promise<PublicUser> {
    const existing = await User.findOne({ email });
    if (existing) {
      throw AppError.conflict('An account with this email already exists');
    }

    const passwordHash = await hashPassword(password);

    const user = await User.create({
      email,
      passwordHash,
      role: ROLES.END_CLIENT,
      status: STATUS.PENDING,
    });

    return toPublicUser(user);
  }

  async loginUser(email: string, password: string): Promise<LoginResult> {
    const user = await User.findOne({ email, deletedAt: null });

    if (!user) {
      throw AppError.unauthorized('Invalid email or password');
    }

    if (user.status === STATUS.INACTIVE || user.status === STATUS.REJECTED) {
      throw AppError.forbidden(`Account is ${user.status}. Please contact support.`);
    }

    const isMatch = await comparePassword(password, user.passwordHash);
    if (!isMatch) {
      throw AppError.unauthorized('Invalid email or password');
    }

    user.lastLoginAt = new Date();
    await user.save();

    return {
      user: toPublicUser(user),
      tokens: generateTokens(user),
    };
  }
}

export default new AuthService();
