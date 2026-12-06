import mongoose from 'mongoose';
export async function connectDatabase(uri) {
  mongoose.set('sanitizeFilter', true);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000, autoIndex: false });
}
export async function ensureIndexes() {
  // The old email index was unique for every account; phone sign-in accounts may have
  // no email, so it is replaced by one that only applies when an email is set.
  const users = mongoose.connection.db.collection('users');
  const old = (await users.indexes().catch(() => [])).find(index => index.name === 'email_1');
  if (old) await users.dropIndex('email_1');
  // These unique indexes are security invariants, not optional optimizations.
  await Promise.all(Object.values(mongoose.models).map(model => model.createIndexes()));
}
export async function disconnectDatabase() { await mongoose.disconnect(); }
