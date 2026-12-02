import mongoose from 'mongoose';

// One row per browser/phone that allowed SkillLink notifications.
const schema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    endpoint: { type: String, required: true, maxlength: 1000 },
    keys: {
      p256dh: { type: String, required: true, maxlength: 200 },
      auth: { type: String, required: true, maxlength: 100 },
    },
    userAgent: { type: String, maxlength: 300 },
  },
  { timestamps: true, strict: 'throw' },
);
schema.index({ endpoint: 1 }, { unique: true });
export const PushSubscription = mongoose.model('PushSubscription', schema);
