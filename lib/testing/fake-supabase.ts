/**
 * Un faux client Supabase pour les tests des écritures serveur (#397) : il
 * NOTE chaque requête (table, opération, filtres, ligne écrite) et rend, par
 * table et par opération, les réponses mises en file par le test — dans
 * l'ordre des appels. Une opération sans réponse en file rend
 * `{ data: null, error: null, count: 0 }`.
 *
 * Chaînable comme le vrai : chaque filtre rend la requête, `maybeSingle` /
 * `single` la terminent, et la requête elle-même se résout (`await`).
 */

export type FakeOperation = "select" | "insert" | "update" | "upsert" | "delete";
export type FakeResponse = { data?: unknown; error?: { message: string; code?: string } | null; count?: number | null };
export type FakeCall = {
  table: string;
  operation: FakeOperation;
  /** La ligne passée à insert / update / upsert. */
  values?: unknown;
  /** Les filtres, dans l'ordre : `["eq", "barcode_raw", "761941341743"]`. */
  filters: unknown[][];
};

const FILTER_METHODS = ["eq", "neq", "gte", "lte", "is", "not", "in", "like", "or", "order", "range", "limit"] as const;

export function createFakeSupabase() {
  const calls: FakeCall[] = [];
  const queues = new Map<string, FakeResponse[]>();

  const respond = (table: string, operation: FakeOperation): FakeResponse => {
    const response = queues.get(`${table}:${operation}`)?.shift() ?? {};
    return { data: response.data ?? null, error: response.error ?? null, count: response.count ?? 0 };
  };

  const query = (call: FakeCall) => {
    const builder: Record<string, unknown> = {};
    for (const method of FILTER_METHODS) {
      builder[method] = (...args: unknown[]) => {
        call.filters.push([method, ...args]);
        return builder;
      };
    }
    // Un `select` après une écriture (`insert(...).select("id")`) garde l'opération d'origine.
    builder.select = () => builder;
    builder.maybeSingle = async () => respond(call.table, call.operation);
    builder.single = async () => respond(call.table, call.operation);
    builder.then = (resolve: (value: FakeResponse) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve(respond(call.table, call.operation)).then(resolve, reject);
    return builder;
  };

  const client = {
    from: (table: string) => {
      const start = (operation: FakeOperation, values?: unknown) => {
        const call: FakeCall = { table, operation, values, filters: [] };
        calls.push(call);
        return query(call);
      };
      return {
        select: () => start("select"),
        insert: (values: unknown) => start("insert", values),
        update: (values: unknown) => start("update", values),
        upsert: (values: unknown) => start("upsert", values),
        delete: () => start("delete"),
      };
    },
  };

  return {
    client,
    calls,
    /** Met une réponse en file pour la prochaine `operation` sur `table`. */
    queue(table: string, operation: FakeOperation, response: FakeResponse) {
      const key = `${table}:${operation}`;
      queues.set(key, [...(queues.get(key) ?? []), response]);
    },
    /** Les appels d'une table et d'une opération, dans l'ordre. */
    callsTo: (table: string, operation: FakeOperation) => calls.filter((call) => call.table === table && call.operation === operation),
  };
}
