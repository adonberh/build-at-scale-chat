import type { DatabasePool } from "./db.js";

export type Room = { id: string; name: string; purpose: string };

export async function listRooms(pool: DatabasePool): Promise<Room[]> {
  const result = await pool.query<Room>(
    `SELECT id, name, purpose FROM rooms
     ORDER BY array_position(ARRAY['lobby', 'general', 'build-help', 'load-testing', 'agents'], id)`
  );
  return result.rows;
}

export async function roomExists(pool: DatabasePool, roomId: string) {
  const result = await pool.query("SELECT 1 FROM rooms WHERE id = $1", [roomId]);
  return result.rowCount === 1;
}
