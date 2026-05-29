import 'dotenv/config';
import mongoose from 'mongoose';
import { RateCard } from '../src/models/rateCardModel';

async function main() {
  await mongoose.connect(process.env.MONGO_URI!);
  const cards = await RateCard.find({ deletedAt: null });
  console.log('Total rate cards:', cards.length);
  cards.forEach(c => console.log(String(c._id), '|', c.name, '| endClientId:', c.endClientId, '| isActive:', c.isActive));
  await mongoose.disconnect();
}
main().catch(console.error);
