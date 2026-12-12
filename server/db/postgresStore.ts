import { Pool } from 'pg';
import type { TenantState } from '../../src/types/restaurant.ts';

let pool: Pool | null = null;
let pgInitialized = false;
let pgLastError: string | null = null;
let writeQueue: Promise<void> = Promise.resolve();

export function getPersistenceDiagnostics(): {
  mode: 'POSTGRESQL_DURABLE' | 'LOCAL_DISK' | 'RENDER_EPHEMERAL_DISK';
  durable: boolean;
  pgConnected: boolean;
  lastError: string | null;
} {
  const hasDbUrl = Boolean(process.env.DATABASE_URL?.trim());
  if (hasDbUrl && pgInitialized && !pgLastError) {
    return {
      mode: 'POSTGRESQL_DURABLE',
      durable: true,
      pgConnected: true,
      lastError: null,
    };
  }
  const onRender = Boolean(process.env.RENDER || process.env.RENDER_EXTERNAL_URL);
  return {
    mode: onRender ? 'RENDER_EPHEMERAL_DISK' : 'LOCAL_DISK',
    durable: !onRender,
    pgConnected: false,
    lastError: pgLastError,
  };
}

export async function initPostgresStore(): Promise<Record<string, TenantState> | null> {
  const dbUrl = process.env.DATABASE_URL?.trim();
  if (!dbUrl) return null;

  try {
    const isLocalHost =
      dbUrl.includes('localhost') || dbUrl.includes('127.0.0.1');
    pool = new Pool({
      connectionString: dbUrl,
      ssl: isLocalHost ? false : { rejectUnauthorized: false },
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });

    await pool.query(`
      CREATE TABLE IF NOT EXISTS casona_tenant_snapshots (
        restaurant_id TEXT PRIMARY KEY,
        state_json JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const res = await pool.query<{ restaurant_id: string; state_json: TenantState }>(
      'SELECT restaurant_id, state_json FROM casona_tenant_snapshots',
    );
    pgInitialized = true;
    pgLastError = null;

    const loaded: Record<string, TenantState> = {};
    for (const row of res.rows) {
      if (row.state_json && typeof row.state_json === 'object') {
        loaded[row.restaurant_id] = row.state_json;
      }
    }
    return loaded;
  } catch (err) {
    pgLastError = err instanceof Error ? err.message : String(err);
    pgInitialized = false;
    return null;
  }
}

export function enqueuePostgresSave(restaurantId: string, snapshot: TenantState): void {
  if (!pool || !pgInitialized) return;
  const activePool = pool;
  const payload = JSON.stringify(snapshot);
  writeQueue = writeQueue
    .then(async () => {
      await activePool.query(
        `
        INSERT INTO casona_tenant_snapshots (restaurant_id, state_json, updated_at)
        VALUES ($1, $2::jsonb, NOW())
        ON CONFLICT (restaurant_id)
        DO UPDATE SET state_json = EXCLUDED.state_json, updated_at = NOW();
        `,
        [restaurantId, payload],
      );
      pgLastError = null;
    })
    .catch((err) => {
      pgLastError = err instanceof Error ? err.message : String(err);
    });
}

export async function flushPostgresWrites(): Promise<void> {
  await writeQueue;
}
