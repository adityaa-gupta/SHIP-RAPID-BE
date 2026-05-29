import { B2bZone } from '../models/rateCardModel';

export interface ZoneResult {
  zone:      B2bZone;
  surcharge: boolean; // true for N3 (HP/J&K), NE1, NE2 regions — extra per-kg charge applies
}

// ── 3-digit pincode overrides (specific hub cities / surcharge states) ────────

const THREE_DIGIT_MAP: Record<number, ZoneResult> = {
  // Kolkata hub → E1
  700: { zone: 'E1', surcharge: false },

  // Guwahati hub → NE1 (surcharge)
  781: { zone: 'NE1', surcharge: true },

  // Bhopal hub → C1
  462: { zone: 'C1', surcharge: false },

  // Mumbai / Bhiwandi hub → W1
  400: { zone: 'W1', surcharge: false },
  401: { zone: 'W1', surcharge: false },
  421: { zone: 'W1', surcharge: false },

  // Bangalore hub → S1
  560: { zone: 'S1', surcharge: false },
  562: { zone: 'S1', surcharge: false },
  563: { zone: 'S1', surcharge: false },

  // Hyderabad hub → S1
  500: { zone: 'S1', surcharge: false },
  501: { zone: 'S1', surcharge: false },
  502: { zone: 'S1', surcharge: false },

  // Chennai hub → S1
  600: { zone: 'S1', surcharge: false },
  601: { zone: 'S1', surcharge: false },
  602: { zone: 'S1', surcharge: false },
  603: { zone: 'S1', surcharge: false },
  604: { zone: 'S1', surcharge: false },

  // Delhi NCR hub → N1
  110: { zone: 'N1', surcharge: false },
  111: { zone: 'N1', surcharge: false },
  112: { zone: 'N1', surcharge: false },

  // Sikkim → NE1 (surcharge)
  737: { zone: 'NE1', surcharge: true },

  // NE states → NE2 (surcharge)
  790: { zone: 'NE2', surcharge: true },
  791: { zone: 'NE2', surcharge: true },
  792: { zone: 'NE2', surcharge: true },
  793: { zone: 'NE2', surcharge: true },
  794: { zone: 'NE2', surcharge: true },
  795: { zone: 'NE2', surcharge: true },
  796: { zone: 'NE2', surcharge: true },
  797: { zone: 'NE2', surcharge: true },
  798: { zone: 'NE2', surcharge: true },
  799: { zone: 'NE2', surcharge: true },
};

// ── 2-digit pincode → zone ────────────────────────────────────────────────────

const TWO_DIGIT_MAP: Record<number, ZoneResult> = {
  // Delhi NCR — N1
  11: { zone: 'N1', surcharge: false },

  // Haryana, Punjab, Chandigarh — N2
  12: { zone: 'N2', surcharge: false },
  13: { zone: 'N2', surcharge: false },
  14: { zone: 'N2', surcharge: false },
  15: { zone: 'N2', surcharge: false },
  16: { zone: 'N2', surcharge: false },

  // Himachal Pradesh — N3 (surcharge)
  17: { zone: 'N3', surcharge: true },

  // Jammu & Kashmir / Ladakh — N3 (surcharge)
  18: { zone: 'N3', surcharge: true },
  19: { zone: 'N3', surcharge: true },

  // UP / Uttarakhand — N2
  20: { zone: 'N2', surcharge: false },
  21: { zone: 'N2', surcharge: false },
  22: { zone: 'N2', surcharge: false },
  23: { zone: 'N2', surcharge: false },
  24: { zone: 'N2', surcharge: false },
  25: { zone: 'N2', surcharge: false },
  26: { zone: 'N2', surcharge: false },
  27: { zone: 'N2', surcharge: false },
  28: { zone: 'N2', surcharge: false },

  // Rajasthan — N2
  30: { zone: 'N2', surcharge: false },
  31: { zone: 'N2', surcharge: false },
  32: { zone: 'N2', surcharge: false },
  33: { zone: 'N2', surcharge: false },
  34: { zone: 'N2', surcharge: false },

  // Gujarat — W2
  36: { zone: 'W2', surcharge: false },
  37: { zone: 'W2', surcharge: false },
  38: { zone: 'W2', surcharge: false },
  39: { zone: 'W2', surcharge: false },

  // Maharashtra / Goa (hub pincodes 400/401/421 handled above) — W2
  40: { zone: 'W2', surcharge: false },
  41: { zone: 'W2', surcharge: false },
  42: { zone: 'W2', surcharge: false },
  43: { zone: 'W2', surcharge: false },
  44: { zone: 'W2', surcharge: false },

  // Madhya Pradesh / Chhattisgarh — C2
  45: { zone: 'C2', surcharge: false },
  46: { zone: 'C2', surcharge: false },
  47: { zone: 'C2', surcharge: false },
  48: { zone: 'C2', surcharge: false },
  49: { zone: 'C2', surcharge: false },

  // Andhra Pradesh / Telangana (hub pincodes 500-502 handled above) — S2
  50: { zone: 'S2', surcharge: false },
  51: { zone: 'S2', surcharge: false },
  52: { zone: 'S2', surcharge: false },
  53: { zone: 'S2', surcharge: false },
  54: { zone: 'S2', surcharge: false },
  55: { zone: 'S2', surcharge: false },

  // Karnataka (hub pincodes 560/562/563 handled above) — S2
  56: { zone: 'S2', surcharge: false },
  57: { zone: 'S2', surcharge: false },
  58: { zone: 'S2', surcharge: false },
  59: { zone: 'S2', surcharge: false },

  // Tamil Nadu / Puducherry (hub pincodes 600-604 handled above) — S2
  60: { zone: 'S2', surcharge: false },
  61: { zone: 'S2', surcharge: false },
  62: { zone: 'S2', surcharge: false },
  63: { zone: 'S2', surcharge: false },
  64: { zone: 'S2', surcharge: false },

  // Tamil Nadu interior — S2
  65: { zone: 'S2', surcharge: false },
  66: { zone: 'S2', surcharge: false },

  // Kerala — S3
  67: { zone: 'S3', surcharge: false },
  68: { zone: 'S3', surcharge: false },
  69: { zone: 'S3', surcharge: false },

  // West Bengal (hub pincode 700 handled above) — E2
  70: { zone: 'E2', surcharge: false },
  71: { zone: 'E2', surcharge: false },
  72: { zone: 'E2', surcharge: false },
  73: { zone: 'E2', surcharge: false },
  74: { zone: 'E2', surcharge: false },

  // Odisha — E2
  75: { zone: 'E2', surcharge: false },
  76: { zone: 'E2', surcharge: false },
  77: { zone: 'E2', surcharge: false },

  // Assam (hub pincode 781 handled above) — E2
  78: { zone: 'E2', surcharge: false },

  // Bihar / Jharkhand — E2
  80: { zone: 'E2', surcharge: false },
  81: { zone: 'E2', surcharge: false },
  82: { zone: 'E2', surcharge: false },
  83: { zone: 'E2', surcharge: false },
  84: { zone: 'E2', surcharge: false },
  85: { zone: 'E2', surcharge: false },
};

export function getZoneForPincode(pincode: string): ZoneResult {
  if (!/^\d{6}$/.test(pincode)) return { zone: 'N1', surcharge: false };

  const threeDigit = parseInt(pincode.substring(0, 3), 10);
  if (THREE_DIGIT_MAP[threeDigit]) return THREE_DIGIT_MAP[threeDigit];

  const twoDigit = Math.floor(threeDigit / 10);
  return TWO_DIGIT_MAP[twoDigit] ?? { zone: 'N1', surcharge: false };
}
