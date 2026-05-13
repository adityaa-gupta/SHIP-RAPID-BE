import 'dotenv/config';
import mongoose from 'mongoose';
import bcrypt from 'bcrypt';
import { User } from '../src/models/userModel';

const EMAIL = 'admin@gmail.com';
const PASSWORD = 'Admin@123';
const BCRYPT_ROUNDS = Number(process.env.BCRYPT_ROUNDS) || 10;

async function seedAdmin() {
  await mongoose.connect(process.env.MONGO_URI);
  console.log('Connected to MongoDB');

  const existing = await User.findOne({ email: EMAIL });
  if (existing) {
    console.log(`User ${EMAIL} already exists — skipping.`);
    process.exit(0);
  }

  const passwordHash = await bcrypt.hash(PASSWORD, BCRYPT_ROUNDS);
  await User.create({
    email: EMAIL,
    passwordHash,
    role: 'admin',
    status: 'approved',
  });

  console.log(`Admin user created: ${EMAIL}`);
  process.exit(0);
}

seedAdmin().catch((err) => {
  console.error(err);
  process.exit(1);
});
