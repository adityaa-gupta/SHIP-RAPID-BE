import mongoose, { Document, Schema } from 'mongoose';

// Maps a Ship-Rapid pickup address to a Boxd warehouse (created lazily on first
// dispatch and reused afterward). Keyed by a deterministic hash of the pickup
// address so identical pickups share one Boxd warehouse.
export interface IBoxdWarehouse extends Document {
  endClientId: mongoose.Types.ObjectId | null;
  addressHash: string;          // sha256 of normalized pickup address
  warehouseName: string;        // unique per Boxd account
  boxdWarehouseId: number;      // Boxd's warehouse id
  warehouseCode: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const boxdWarehouseSchema = new Schema<IBoxdWarehouse>(
  {
    endClientId:     { type: Schema.Types.ObjectId, ref: 'User', default: null },
    addressHash:     { type: String, required: true },
    warehouseName:   { type: String, required: true },
    boxdWarehouseId: { type: Number, required: true },
    warehouseCode:   { type: String, default: null },
  },
  { timestamps: true },
);

boxdWarehouseSchema.index({ addressHash: 1 }, { unique: true });

export const BoxdWarehouse = mongoose.model<IBoxdWarehouse>('BoxdWarehouse', boxdWarehouseSchema);
