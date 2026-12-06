import mongoose from 'mongoose';
// One-time sign-in codes sent by SMS. Only a keyed hash of the code is stored.
const schema = new mongoose.Schema({
  phoneNumber: { type: String, required: true },
  codeHash: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true },
  consumedAt: { type: Date, default: null },
}, { timestamps: true, strict: 'throw' });
schema.index({ phoneNumber: 1, createdAt: -1 });
// Old codes are removed an hour after they expire (the hour keeps the hourly send limit).
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 3600 });
export const PhoneCode = mongoose.model('PhoneCode', schema);
