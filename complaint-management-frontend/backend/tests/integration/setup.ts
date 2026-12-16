import mongoose from "mongoose";
import request from "supertest";
import { MongoMemoryServer } from "mongodb-memory-server";
import type { Express } from "express";
import { resetAndSeedDatabase } from "../../scripts/seedReset";

let mongoServer: MongoMemoryServer | null = null;
let cachedApp: Express | null = null;

export interface TestSession {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    name: string;
    email: string;
    role: string;
    department: string;
  };
}

export async function startTestContext(): Promise<Express> {
  process.env.NODE_ENV = "test";
  process.env.LOG_LEVEL = "silent";
  process.env.SKIP_AUTO_DB_CONNECT = "true";

  if (!mongoServer) {
    mongoServer = await MongoMemoryServer.create();
  }

  const uri = mongoServer.getUri();
  process.env.MONGODB_URI = uri;

  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });
  }

  if (!cachedApp) {
    const mod = await import("../../server");
    cachedApp = mod.default;
  }

  await resetAndSeedDatabase();
  return cachedApp;
}

export async function resetTestDatabase(): Promise<void> {
  await resetAndSeedDatabase();
}

export async function stopTestContext(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (mongoServer) {
    await mongoServer.stop();
    mongoServer = null;
  }
}

export async function loginAs(
  app: Express,
  email: string,
  password = "Password@123"
): Promise<TestSession> {
  const res = await request(app)
    .post("/api/auth/login")
    .send({ email, password })
    .expect(200);
  return res.body as TestSession;
}
