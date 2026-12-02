import mongoose from 'mongoose';

let memoryServer = null;

/**
 * Uses TEST_MONGODB_URI if provided (e.g. a local MongoDB), otherwise an in-memory MongoDB.
 * Each test file gets its own database so files can run independently.
 */
export async function connectTestDb(name) {
  let uri = process.env.TEST_MONGODB_URI;
  if (!uri) {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    memoryServer = await MongoMemoryServer.create();
    uri = memoryServer.getUri();
  }
  await mongoose.connect(uri, { dbName: `aidevhub_test_${name}_${Date.now()}` });
}

export async function disconnectTestDb() {
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
    await mongoose.connection.close();
  }
  if (memoryServer) await memoryServer.stop();
}
