/**
 * The shape of `work[]`, and the one function that reads it as a list of roles.
 *
 * A `work` entry is a company. Most hold a single role and carry its fields directly --
 * `position`, `startDate`, `summary` and the rest sit beside `company`. A company where more
 * than one role was held can instead carry a `positions` array, each element one role with
 * its own id, title, dates, summary, highlights and skills, and the company keeps only what
 * the roles share: its name, and flags such as `personal`.
 *
 * A personal project with `positions` is written the other way round. One job title covers
 * several projects, so the title is the shared heading, in `company`, and each `position`
 * names a project. `workRoles` puts the two back, so its callers always find a job title in
 * `position` and a company or project in `company`.
 *
 * Every consumer except the page's history section wants roles rather than companies -- the
 * JSON-LD publishes one node per role, LinkedIn lists one entry per role, the text and Word
 * documents give each role its own heading -- so they call `workRoles` and never see the
 * nesting. That is what kept the change to the schema from rippling through each of them.
 *
 * A plain module with no imports on purpose: it is loaded by the browser (the history
 * section, the admin editor, the LinkedIn generator) and by Node (the build plugins), and
 * neither side may pull in anything the other cannot run.
 */

/** A loose record, as the plugins read `resume.json`: every field may be missing or malformed. */
export type WorkRecord = Record<string, any>;

/**
 * A role, flattened: the company's fields with the position's laid over them.
 *
 * `companyId` is the id of the enclosing company when the role came from a `positions`
 * array, and absent for a single-role company, whose own id is the role's id. `id` is
 * always the role's, so anything that refers to a role by id -- `linkedin.config.json`
 * groups, for one -- keeps working when a company is split into positions.
 */
export type WorkRole = WorkRecord & { companyId?: string };

/** The roles a company holds, in the order the company lists them. */
export function positionsOf(entry: WorkRecord): Array<WorkRecord> {
  return Array.isArray(entry.positions) ? entry.positions : [entry];
}

/** True when the company holds its roles in a `positions` array. */
export const hasPositions = (entry: WorkRecord): boolean => Array.isArray(entry.positions);

/**
 * Every role in `work`, each flattened onto its company, in source order.
 *
 * A position's own field wins over the company's -- a position's `website` is its
 * repository, and the company's, if it has one, is only a fallback -- so a company can set
 * a default such as `remote` once and a position can still differ from it.
 *
 * In a personal entry with `positions`, `company` holds the job title and `position` the
 * project (see the top of this file), so the two are exchanged here. A single-role personal
 * entry already has them the usual way round and is left alone.
 *
 * `path` is where the role sits in the file -- `work[3]` or `work[1].positions[0]` -- so a
 * warning can name the entry a person would go looking for. It is not resume data, and no
 * output carries it.
 */
export function workRoles(work: unknown): Array<WorkRole & { path: string }> {
  if (!Array.isArray(work)) return [];
  return work.flatMap((entry: WorkRecord, index: number) => {
    if (!hasPositions(entry)) return [{ ...entry, path: `work[${index}]` }];
    const { positions, id, ...shared } = entry;
    return (positions as Array<WorkRecord>).map((position, at) => {
      const role = { ...shared, ...position, companyId: id, path: `work[${index}].positions[${at}]` } as WorkRole & { path: string };
      return role.personal === true ? { ...role, company: role.position, position: role.company } : role;
    });
  });
}
