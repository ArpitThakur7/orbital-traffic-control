export const FIELDS = ['id', 'name', 'intl', 'epoch', 'meanMotion', 'ecc', 'inc', 'raan', 'argp', 'ma', 'bstar', 'ndot', 'nddot', 'type', 'owner', 'launch', 'ops'] as const;

export type ObjectType = 'PAY' | 'R/B' | 'DEB' | 'UNK';

export interface SpaceObject {
  id: number; name: string; intl: string; epoch: string;
  meanMotion: number; ecc: number; inc: number; raan: number; argp: number; ma: number; bstar: number; ndot: number; nddot: number;
  type: ObjectType; owner: string; launch: string; ops: string;
}

/** Rows instead of objects: field names once, not 20,000 times. */
export interface CatalogFile { fetchedAt: string; source: string; fields: readonly string[]; rows: (string | number)[][] }

export const readCatalog = (file: CatalogFile): SpaceObject[] =>
  file.rows.map((row) => Object.fromEntries(file.fields.map((f, i) => [f, row[i]])) as unknown as SpaceObject);

/** The series an object belongs to, by the first word of its name: STARLINK-1234 is STARLINK. */
export const first = (o: SpaceObject) => o.name.split(/[-\s(]/)[0].toUpperCase();
export const works = (o: SpaceObject) => '+PBSX'.includes(o.ops || '-');

/** Catalogued pieces of the 2009 collision still in orbit at the start of each year from 2010. */
export interface Debris2009 { from: 2010; iridium: { total: number; left: number[] }; cosmos: { total: number; left: number[] } }
