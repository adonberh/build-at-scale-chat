import { randomUUID } from "node:crypto";
import type { DatabasePool } from "./db.js";
import { roomExists } from "./rooms.js";

export type Message = {
  id: string;
  roomId: string;
  userId: string;
  username: string;
  body: string;
  createdAt: string;
  debug: {
    acceptedByInstanceId: string;
    kafka?: { topic: string; partition: number; offset: string; consumerId: string };
  };
};

export type NewMessage = Omit<Message, "createdAt" | "debug"> & { id?: string };

function rowToMessage(row: Record<string, unknown>): Message {
  return {
    id: String(row.id),
    roomId: String(row.room_id),
    userId: String(row.user_id),
    username: String(row.username),
    body: String(row.body),
    createdAt: new Date(String(row.created_at)).toISOString(),
    debug: { acceptedByInstanceId: String(row.accepted_by_instance_id) }
  };
}

export function validateMessage(input: Partial<NewMessage>) {
  if (!input.userId?.trim()) throw new Error("userId is required");
  if (!input.username?.trim() || input.username.trim().length > 40) throw new Error("username must be 1-40 characters");
  if (!input.body?.trim() || input.body.trim().length > 2000) throw new Error("body must be 1-2000 characters");
}

export async function createMessage(pool: DatabasePool, roomId: string, input: Partial<NewMessage>, instanceId: string) {
  validateMessage(input);
  if (!(await roomExists(pool, roomId))) throw new Error("room not found");
  const id = input.id ?? randomUUID();
  const values = [id, roomId, input.userId!.trim(), input.username!.trim(), input.body!.trim(), instanceId];
  const inserted = await pool.query(
    `INSERT INTO messages (id, room_id, user_id, username, body, accepted_by_instance_id)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (id) DO NOTHING RETURNING *`, values
  );
  if (inserted.rowCount === 1) return { message: rowToMessage(inserted.rows[0]), created: true };
  const existing = await pool.query("SELECT * FROM messages WHERE id = $1", [id]);
  return { message: rowToMessage(existing.rows[0]), created: false };
}

export async function getMessages(pool: DatabasePool, roomId: string, limit = 100) {
  const result = await pool.query(
    `SELECT * FROM (
       SELECT * FROM messages WHERE room_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2
     ) recent ORDER BY created_at ASC, id ASC`,
    [roomId, Math.min(Math.max(limit, 1), 200)]
  );
  return result.rows.map(rowToMessage);
}
