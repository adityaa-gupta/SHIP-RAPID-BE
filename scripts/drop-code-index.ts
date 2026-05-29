import 'dotenv/config';
import mongoose from 'mongoose';

async function main() {
  await mongoose.connect(process.env.MONGO_URI!);
  const db = mongoose.connection.db!;
  try {
    await db.collection('ratecards').dropIndex('code_1');
    console.log('Dropped stale index: code_1');
  } catch (e: unknown) {
    const err = e as { codeName?: string; message?: string };
    if (err.codeName === 'IndexNotFound') {
      console.log('Index code_1 not found — nothing to drop.');
    } else {
      throw e;
    }
  }
  await mongoose.disconnect();
}
main().catch(console.error);
