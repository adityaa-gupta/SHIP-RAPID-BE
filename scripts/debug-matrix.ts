import 'dotenv/config';
import mongoose from 'mongoose';
import { RateCard } from '../src/models/rateCardModel';

async function main() {
  await mongoose.connect(process.env.MONGO_URI!);
  const rc = await RateCard.findOne({ name: 'Default B2B Rate Card', deletedAt: null });
  if (!rc) { console.log('Not found'); return; }

  console.log('zones count:', rc.zones?.length);

  const matrix = rc.zoneMatrix as Record<string, Record<string, number>>;
  console.log('zoneMatrix type:', typeof matrix);
  console.log('zoneMatrix keys:', Object.keys(matrix));

  // Simulate JSON round-trip (what Express res.json does)
  const toPublicResult = {
    zones:      rc.zones,
    zoneMatrix: rc.zoneMatrix,
  };
  const serialized = JSON.parse(JSON.stringify(toPublicResult));
  console.log('\nAfter JSON.stringify + JSON.parse:');
  console.log('zoneMatrix keys:', Object.keys(serialized.zoneMatrix ?? {}));
  const firstKey = Object.keys(serialized.zoneMatrix ?? {})[0];
  if (firstKey) console.log('First row [' + firstKey + ']:', serialized.zoneMatrix[firstKey]);

  await mongoose.disconnect();
}
main().catch(console.error);
