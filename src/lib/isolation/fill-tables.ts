import { prisma } from "@/lib/prisma";

/**
 * For tests: gives someone a row in every table that belongs to a person or a workspace. It
 * reads the tables from the database, so a new one is covered without anyone remembering to.
 */

type Column = {
  table: string;
  column: string;
  hasDefault: boolean;
  type: string;
  scale: number | null;
};
type Link = { table: string; column: string; to: string; toColumn: string };
type Row = Record<string, unknown>;

export type Structure = { columns: Map<string, Column[]>; links: Link[]; order: string[] };
export type Rows = Map<string, Row>;

const OWNERS = ["Tenant", "User"];
const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

function leadsToOwner(table: string, links: Link[], seen = new Set<string>()): boolean {
  if (OWNERS.includes(table)) return true;
  if (seen.has(table)) return false;
  seen.add(table);
  return links.some((link) => link.table === table && leadsToOwner(link.to, links, seen));
}

/** Every table that leads to a User or a Tenant, parents first. */
export async function readStructure(): Promise<Structure> {
  const [columns, links] = await Promise.all([
    prisma.$queryRaw<Column[]>`
      SELECT table_name AS "table", column_name AS "column",
        column_default IS NOT NULL AS "hasDefault", udt_name AS "type", numeric_scale AS "scale"
      FROM information_schema.columns WHERE table_schema = current_schema()
      ORDER BY table_name, ordinal_position`,
    prisma.$queryRaw<Link[]>`
      SELECT src.relname AS "table", a.attname AS "column",
        dst.relname AS "to", f.attname AS "toColumn"
      FROM pg_constraint c
      JOIN pg_class src ON src.oid = c.conrelid
      JOIN pg_class dst ON dst.oid = c.confrelid
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
      JOIN pg_attribute f ON f.attrelid = c.confrelid AND f.attnum = c.confkey[1]
      WHERE c.contype = 'f' AND c.connamespace = current_schema()::regnamespace`,
  ]);
  const byTable = new Map<string, Column[]>();
  for (const row of columns) byTable.set(row.table, [...(byTable.get(row.table) ?? []), row]);

  const personal = [...byTable.keys()].filter((table) => leadsToOwner(table, links));
  const order = [...OWNERS];
  while (order.length < personal.length) {
    const ready = personal.filter(
      (table) =>
        !order.includes(table) &&
        links.every(
          (link) =>
            link.table !== table ||
            link.to === table ||
            order.includes(link.to) ||
            !personal.includes(link.to)
        )
    );
    if (ready.length === 0) throw new Error("Some tables point at each other in a circle.");
    order.push(...ready);
  }
  return { columns: byTable, links, order };
}

/** An amount no real page would show. It goes into every column with money in it. */
export const MARKED_MONEY = 481516.23;

function sample(mark: string, { table, column, type, scale }: Column): unknown {
  if (type === "_text") return [mark];
  if (type.startsWith("_")) return [];
  if (type === "text" || type === "varchar") return `${mark}-${table}-${column}`;
  if (type === "numeric") return scale === 2 ? MARKED_MONEY : 1.5;
  if (type.startsWith("timestamp") || type === "date") return new Date();
  if (type === "json" || type === "jsonb") return JSON.stringify({ mark });
  if (type.startsWith("int") || type.startsWith("float")) return 1;
  if (type === "bool") return true;
  return null;
}

/** The tables that are one person's own, even when they share a workspace. */
export const privateTables = ({ links, order }: Structure) =>
  order.filter((table) =>
    links.some(
      (link) =>
        link.table === table && (link.column === "userId" || link.to === "TelemetryIdentity")
    )
  );

/**
 * Fills the tables for one person, and gives back the rows by table. `values` are for
 * columns where a made-up value won't do. `rows` holds the ones that are there already.
 */
export async function fillTables(
  structure: Structure,
  mark: string,
  values: Record<string, Row>,
  tables = structure.order,
  rows: Rows = new Map()
): Promise<Rows> {
  const enums = await prisma.$queryRaw<{ name: string; first: string }[]>`
    SELECT t.typname AS "name", (array_agg(e.enumlabel ORDER BY e.enumsortorder))[1] AS "first"
    FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid GROUP BY t.typname`;
  const firstOf = new Map(enums.map((row) => [row.name, row.first]));

  for (const table of tables) {
    const names: string[] = [];
    const casts: string[] = [];
    const cells: unknown[] = [];
    for (const column of structure.columns.get(table)!) {
      const link = structure.links.find((l) => l.table === table && l.column === column.column);
      const given = values[table]?.[column.column];
      let value: unknown;
      if (given !== undefined) value = given;
      else if (link) value = rows.get(link.to)?.[link.toColumn] ?? null;
      else if (column.column === "id" && column.type === "text") value = `${mark}-${table}`;
      else if (column.hasDefault) continue;
      else value = firstOf.get(column.type) ?? sample(mark, column);
      names.push(quote(column.column));
      cells.push(value);
      const list = column.type.startsWith("_");
      casts.push(`$${cells.length}::${list ? `${column.type.slice(1)}[]` : quote(column.type)}`);
    }
    const [saved] = await prisma.$queryRawUnsafe<Row[]>(
      `INSERT INTO ${quote(table)} (${names.join(", ")}) VALUES (${casts.join(", ")}) RETURNING *`,
      ...cells
    );
    rows.set(table, saved);
  }
  return rows;
}

/** A fingerprint of everything that belongs to someone, table by table. */
export async function fingerprint(structure: Structure, rows: Rows, tables = structure.order) {
  const personal = privateTables(structure);
  const prints = await Promise.all(
    tables.map(async (table) => {
      const keys: [string, unknown][] = structure.links
        .filter((link) => link.table === table && rows.get(link.to)?.[link.toColumn] != null)
        // Someone's own things in a shared workspace: the workspace would match their partner's too.
        .filter((link) => link.to !== "Tenant" || !personal.includes(table))
        .map((link) => [link.column, rows.get(link.to)![link.toColumn]]);
      const id = rows.get(table)?.id;
      if (id) keys.push(["id", id]);
      const mine = keys.map(([name], index) => `${quote(name)} = $${index + 1}`).join(" OR ");
      const [{ print }] = await prisma.$queryRawUnsafe<{ print: string }[]>(
        `SELECT count(*) || ':' || md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), ''))
           AS print FROM ${quote(table)} t WHERE ${mine}`,
        ...keys.map(([, value]) => value)
      );
      return [table, print] as const;
    })
  );
  return Object.fromEntries(prints);
}
