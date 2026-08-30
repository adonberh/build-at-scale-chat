import pg from "pg";

const { Pool } = pg;

export function createPool(connectionString = process.env.DATABASE_URL ?? "postgres://chat:chat@localhost:5433/chat") {
  return new Pool({ connectionString });
}

export type DatabasePool = ReturnType<typeof createPool>;
