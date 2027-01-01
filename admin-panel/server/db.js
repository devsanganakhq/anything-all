import pg from "pg";

const { Pool } = pg;

/**
 * Creates a uniform callable `sql(text, params)` adapter backed by `pg.Pool`.
 * Supports `sql.transaction(async (tx) => ...)` and `sql.exec(rawSql)`.
 */
export function createDb(connectionString) {
  const isLocal = /localhost|127\.0\.0\.1/i.test(connectionString);
  const pool = new Pool({
    connectionString,
    max: 10,
    ssl: isLocal ? undefined : { rejectUnauthorized: false },
  });

  async function sql(text, params = []) {
    const res = await pool.query(text, params);
    return res.rows;
  }

  sql.exec = async (rawSql) => {
    await pool.query(rawSql);
  };

  sql.transaction = async (fn) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const tx = async (text, params = []) => {
        const res = await client.query(text, params);
        return res.rows;
      };
      const out = await fn(tx);
      await client.query("COMMIT");
      return out;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  };

  sql.close = async () => {
    await pool.end();
  };

  return sql;
}
