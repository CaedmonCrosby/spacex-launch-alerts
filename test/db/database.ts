import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import type { Fetch } from '../../shared/http';

// Keep dates as 'YYYY-MM-DD' strings, as PostgREST returns them.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

const rolesSql = readFileSync(new URL('./supabase-roles.sql', import.meta.url), 'utf8');
export const schemaSql = readFileSync(new URL('../../supabase/schema.sql', import.meta.url), 'utf8');

function databaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (url === undefined || url === '') {
    throw new Error('Set TEST_DATABASE_URL to a Postgres server where the tests may create databases.');
  }
  return url;
}

export interface TestDatabase {
  /** Connects as the database owner, like the Supabase SQL Editor. */
  connect(): Promise<pg.Client>;
  /** Connects and switches to an API role for the whole session. */
  connectAs(role: 'anon' | 'authenticated' | 'service_role'): Promise<pg.Client>;
  drop(): Promise<void>;
}

export async function createTestDatabase(): Promise<TestDatabase> {
  const name = `alerts_test_${randomUUID().replace(/-/g, '')}`;
  const admin = new pg.Client({ connectionString: databaseUrl() });
  await admin.connect();
  await admin.query(`create database ${name}`);
  await admin.end();

  const clients: pg.Client[] = [];
  const connect = async (): Promise<pg.Client> => {
    const url = new URL(databaseUrl());
    url.pathname = `/${name}`;
    const client = new pg.Client({ connectionString: url.toString() });
    await client.connect();
    clients.push(client);
    return client;
  };

  const owner = await connect();
  await owner.query(rolesSql);
  await owner.query(schemaSql);

  return {
    connect,
    async connectAs(role) {
      const client = await connect();
      await client.query(`set role ${role}`);
      return client;
    },
    async drop() {
      await Promise.all(clients.map((client) => client.end().catch(() => undefined)));
      const cleanup = new pg.Client({ connectionString: databaseUrl() });
      await cleanup.connect();
      await cleanup.query(`drop database if exists ${name} with (force)`);
      await cleanup.end();
    },
  };
}

/**
 * Stands in for PostgREST's `POST /rest/v1/rpc/<name>`: calls the function as
 * service_role with the JSON body as named arguments. Returns the rows of a
 * set-returning function, the value of a scalar one, and 204 for void.
 */
export function rpcFetch(client: pg.Client): Fetch {
  return async (input, init) => {
    const match = /\/rest\/v1\/rpc\/([a-z_]+)$/.exec(input);
    const name = match?.[1];
    if (name === undefined || init?.method !== 'POST' || typeof init.body !== 'string') {
      return new Response('not an rpc call', { status: 404 });
    }
    const args = JSON.parse(init.body) as Record<string, unknown>;
    const keys = Object.keys(args);
    const named = keys.map((key, index) => `${key} => $${String(index + 1)}`).join(', ');
    const { rows: procs } = await client.query<{ proretset: boolean; returns_void: boolean }>(
      `select proretset, prorettype = 'void'::regtype as returns_void
       from pg_proc where proname = $1 and pronamespace = 'public'::regnamespace`,
      [name],
    );
    const proc = procs[0];
    if (proc === undefined) return new Response('no such function', { status: 404 });
    try {
      await client.query('set role service_role');
      const { rows } = await client.query<Record<string, unknown>>(
        `select * from public.${name}(${named})`,
        keys.map((key) => args[key]),
      );
      if (proc.returns_void) return new Response(null, { status: 204 });
      const body = proc.proretset ? rows : (Object.values(rows[0] ?? {})[0] ?? null);
      return new Response(JSON.stringify(body), { status: 200 });
    } catch (error) {
      return new Response(JSON.stringify({ message: String(error) }), { status: 400 });
    } finally {
      await client.query('reset role');
    }
  };
}
