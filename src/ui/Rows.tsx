/** Facts as name and value. Rows with no value are left out. */
export const Rows = ({ rows }: { rows: [string, string | undefined | false][] }) => <dl className="rows">{rows.map(([k, v]) => v && <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
