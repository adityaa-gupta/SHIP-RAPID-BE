import 'dotenv/config';
import mongoose from 'mongoose';
import { Pincode } from '../src/models/pincodeModel';

// States classified as 'special' — HP, J&K, all NE states
const SPECIAL_STATES = new Set([
  'Himachal Pradesh',
  'Jammu And Kashmir',
  'Arunachal Pradesh',
  'Assam',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Sikkim',
  'Tripura',
  'Andaman And Nicobar Islands',
  'Lakshadweep',
  'Dadra And Nagar Haveli And Daman And Diu',
]);

// Districts classified as 'metro' (major logistics hubs)
const METRO_DISTRICTS = new Set([
  'New Delhi',
  'South Delhi',
  'North Delhi',
  'East Delhi',
  'West Delhi',
  'North West Delhi',
  'South West Delhi',
  'Central Delhi',
  'Kolkata',
  'Mumbai',
  'Mumbai Suburban',
  'Mumbai City',
  'Thane',
  'Pune',
  'Bengaluru',
  'Bangalore',
  'Bangalore Urban',
  'Hyderabad',
  'Chennai',
  'Ahmedabad',
  'Surat',
  'Vadodara',
  'Jaipur',
  'Lucknow',
  'Kanpur',
  'Nagpur',
  'Bhopal',
  'Indore',
  'Kochi',
  'Ernakulam',
  'Coimbatore',
  'Vizag',
  'Visakhapatnam',
  'Patna',
  'Chandigarh',
  'Gurgaon',
  'Gurugram',
  'Faridabad',
  'Ghaziabad',
  'Noida',
  'Gautam Buddha Nagar',
  'Bhiwandi',
]);

// Districts classified as 'local' (immediate outskirts / tier-2 of metros)
const LOCAL_DISTRICTS = new Set([
  'Palghar',
  'Raigad',
  'Navi Mumbai',
  'Howrah',
  'North 24 Parganas',
  'South 24 Parganas',
  'Ranga Reddy',
  'Medchal-Malkajgiri',
  'Kanchipuram',
  'Chengalpattu',
  'Barabanki',
  'Hapur',
  'Meerut',
  'Sonipat',
  'Panipat',
  'Jhajjar',
  'Alwar',
  'Gandhinagar',
  'Anand',
  'Mehsana',
  'Rupnagar',
  'Mohali',
  'Sas Nagar',
]);

async function seedZoneCategories() {
  await mongoose.connect(process.env.MONGO_URI!);
  console.log('Connected to MongoDB');

  // Set special states first (highest priority)
  const specialRes = await Pincode.updateMany(
    { state: { $in: Array.from(SPECIAL_STATES) } },
    { $set: { zoneCategory: 'special' } },
  );
  console.log(`Marked ${specialRes.modifiedCount} pincodes as 'special'`);

  // Set metro districts
  const metroRes = await Pincode.updateMany(
    { district: { $in: Array.from(METRO_DISTRICTS) }, zoneCategory: null },
    { $set: { zoneCategory: 'metro' } },
  );
  console.log(`Marked ${metroRes.modifiedCount} pincodes as 'metro'`);

  // Set local districts (outskirts of metros)
  const localRes = await Pincode.updateMany(
    { district: { $in: Array.from(LOCAL_DISTRICTS) }, zoneCategory: null },
    { $set: { zoneCategory: 'local' } },
  );
  console.log(`Marked ${localRes.modifiedCount} pincodes as 'local'`);

  // Everything else → regional
  const regionalRes = await Pincode.updateMany(
    { zoneCategory: null },
    { $set: { zoneCategory: 'regional' } },
  );
  console.log(`Marked ${regionalRes.modifiedCount} pincodes as 'regional'`);

  await mongoose.disconnect();
  console.log('Done.');
}

seedZoneCategories().catch((err) => { console.error(err); process.exit(1); });
