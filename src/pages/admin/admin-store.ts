/**
 * State for the dev-only resume editor.
 *
 * Deliberately a module singleton rather than a DI registration. Registering it would
 * mean naming it in `main.ts`, which would pull the whole editor into the production
 * bundle; keeping it here means nothing outside `src/pages/admin` ever references it,
 * which is what lets Rollup drop the editor entirely from a build.
 *
 * It also does not go through `IResumeStore`. That store reads the `resume.json` that
 * was imported at build time, which goes stale the moment the editor writes the file.
 * The editor always works from a fresh `GET /__resume` instead.
 */
import type { ILogger } from "aurelia";

/**
 * One role: what a single-role company holds directly, and what each element of a
 * company's `positions` holds. See `resume-work.ts` for the shape of `work[]`.
 */
export interface IEditableRole {
  /** As `IEditableCompany.id`: minted once by `newWorkId`, never edited, never reused. */
  id?: string;
  position: string;
  startDate: string;
  endDate: string;
  summary?: string;
  website?: string;
  remote?: boolean;
  contract?: boolean;
  highlights?: Array<string>;
  skills?: Array<string>;
  showOnShort?: boolean;
  notable?: boolean;
}

export interface IEditableCompany {
  /**
   * Permanent, opaque and not editable. Minted by `newWorkId` when the entry is created and
   * never touched again: it identifies the entry, so correcting a company name or a date
   * must not disturb it.
   *
   * Optional on the type only because an entry added to `resume.json` by hand arrives
   * without one. `issues` reports that as an error rather than quietly minting one, because
   * anything already referring to that entry by id is broken either way and a silent fix
   * would hide it.
   */
  id?: string;
  company: string;
  /**
   * The role fields, present on a single-role company and absent on one that holds
   * `positions`, where each position carries its own.
   */
  position?: string;
  startDate?: string;
  endDate?: string;
  summary?: string;
  website?: string;
  remote?: boolean;
  contract?: boolean;
  personal?: boolean;
  highlights?: Array<string>;
  skills?: Array<string>;
  showOnShort?: boolean;
  notable?: boolean;
  /** Several roles at this company, each with its own title and dates. */
  positions?: Array<IEditableRole>;
}

/**
 * The roles a company holds: its `positions`, or the company itself when it holds one role.
 * The editor's counterpart to `positionsOf` in `resume-work.ts`, typed for editing.
 */
export const rolesOf = (company: IEditableCompany): Array<IEditableRole> => company.positions ?? [company as IEditableRole];

/** The fields that move from a company onto its first position when it is split. */
const ROLE_FIELDS = ["position", "startDate", "endDate", "summary", "website", "highlights", "skills", "showOnShort", "notable"] as const;

export interface IEditableSkill {
  name: string;
  priority: number;
  categories: Array<string>;
  url?: string;
  aliases?: Array<string>;
  hide?: boolean;
}

/** One role that lists a skill. See `AdminStore.positionsUsingSkill`. */
export interface ISkillUse {
  company: IEditableCompany;
  role: IEditableRole;
  ordinal: number;
  via: string | null;
}

export interface IEditableProfile {
  network: string;
  url: string;
  icon?: string;
}

/** Every field is optional: the resume renders these as plain text, blanks included. */
export interface IEditableLocation {
  address?: string;
  postalCode?: string;
  city?: string;
  countryCode?: string;
  region?: string;
  countryName?: string;
  [field: string]: unknown;
}

/**
 * The index signature carries the `summary1`..`summaryN` paragraphs, which are numbered
 * rather than an array because the resume templates name them individually
 * (`basics.summary4`) and place them in different sections.
 */
export interface IEditableBasics {
  name: string;
  label?: string;
  image?: string;
  email?: string;
  phone?: string;
  phone2?: string;
  website?: string;
  location: IEditableLocation;
  profiles: Array<IEditableProfile>;
  [field: string]: unknown;
}

/**
 * The index signature matters: the editor only touches four sections, but it saves the
 * whole document back, so every other section has to survive the round trip untouched.
 */
export interface IEditableResume {
  basics: IEditableBasics;
  work: Array<IEditableCompany>;
  skills: Array<IEditableSkill>;
  skillCategories: Array<string>;
  [section: string]: unknown;
}

export interface IIssue {
  level: "error" | "warning";
  message: string;
}

const ENDPOINT = "/__resume";
/** Stands in for `resume.basics` before anything is loaded, so the getter never returns null. */
const NO_BASICS: IEditableBasics = { name: "", location: {}, profiles: [] };
/** A trailing-dot-free address is still a typo worth flagging, so this only checks the shape. */
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
/** Mirrors `siteRoot` in `resume-content.ts`, which fails the build on anything else. */
const SITE_ROOT = /^https?:\/\/[^\s/?#]+$/;
const MONTH = /^\d{4}-\d{2}$/;
/** An ongoing role. Valid for `endDate` only -- a start date cannot be "Present". */
const PRESENT = /^present$/i;

/** The `work[].id` alphabet and length, matching the `^[a-z0-9]{8}$` the schema enforces. */
const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const ID_LENGTH = 8;
/**
 * Rejection threshold for unbiased sampling. 256 % 36 is 4, so mapping a raw byte straight
 * through `% 36` would make the first four letters about 1.6% likelier than the rest.
 * Discarding the four values above 251 costs one comparison and removes the skew.
 */
const ID_LIMIT = 256 - (256 % ID_ALPHABET.length);

/**
 * A new opaque id for a work entry.
 *
 * Deliberately carries nothing -- not the company, not a date, not a counter. An id derived
 * from the entry has to be either kept in step with it or allowed to go stale; one derived
 * from nothing has neither problem, which is the whole reason these are random.
 *
 * `crypto.getRandomValues` rather than `Math.random`: the ids are served publicly at
 * douglaskent.com/resume.json, and a generator whose output is guessable from previous
 * output is not worth the nothing it saves here.
 */
export function newWorkId(): string {
  let id = "";
  /** Oversized so the common case is a single draw even after a few rejections. */
  const bytes = new Uint8Array(ID_LENGTH * 2);
  while (id.length < ID_LENGTH) {
    crypto.getRandomValues(bytes);
    for (const byte of bytes) {
      if (byte >= ID_LIMIT) {
        continue;
      }
      id += ID_ALPHABET[byte % ID_ALPHABET.length];
      if (id.length === ID_LENGTH) {
        break;
      }
    }
  }
  return id;
}

export class AdminStore {
  /**
   * Set once by `Admin`. The store is constructed at module load, outside any DI
   * activation context, so it cannot `resolve(ILogger)` for itself.
   */
  private log: ILogger | null = null;

  public useLogger(logger: ILogger): void {
    this.log = logger;
  }

  public resume: IEditableResume | null = null;
  public dirty = false;
  public busy = false;
  public status = "";

  public async load(): Promise<void> {
    this.busy = true;
    this.status = "loading...";
    try {
      const response = await fetch(ENDPOINT);
      if (!response.ok) {
        throw new Error(`${response.status} ${response.statusText}`);
      }
      const resume = (await response.json()) as IEditableResume;
      /**
       * The editor binds two-way straight into these, so they have to exist before the
       * views do. Only ever adds what is missing, so a normal document round-trips
       * unchanged.
       */
      resume.basics ??= { name: "", location: {}, profiles: [] };
      resume.basics.location ??= {};
      resume.basics.profiles ??= [];
      this.resume = resume;
      this.dirty = false;
      this.status = `loaded ${this.resume.work.length} companies, ${this.resume.skills.length} skills, ${this.resume.skillCategories.length} categories`;
    } catch (error) {
      this.status = `load failed: ${(error as Error).message}`;
      this.log?.error("load failed", error);
    } finally {
      this.busy = false;
    }
  }

  public async save(): Promise<void> {
    if (!this.resume || this.errors.length > 0) {
      return;
    }
    this.busy = true;
    this.status = "saving...";
    try {
      const response = await fetch(ENDPOINT, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(this.resume),
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(body.error ?? `${response.status} ${response.statusText}`);
      }
      this.dirty = false;
      this.status = `saved at ${new Date().toLocaleTimeString()}`;
    } catch (error) {
      this.status = `save failed: ${(error as Error).message}`;
      this.log?.error("save failed", error);
    } finally {
      this.busy = false;
    }
  }

  /**
   * Bumped by every mutation. Templates pass it into cross-entity lookups like
   * `users(category, store.revision)` purely so those bindings re-evaluate: Aurelia
   * re-runs a method call only when its *arguments* change, and it cannot see that a
   * nested `skill.categories` array was spliced somewhere else on the page.
   */
  public revision = 0;

  public touch(): void {
    this.dirty = true;
    this.revision++;
  }

  // ------------------------------------------------------------------- basics

  public get basics(): IEditableBasics {
    return this.resume?.basics ?? NO_BASICS;
  }

  public get profiles(): Array<IEditableProfile> {
    return this.basics.profiles;
  }

  public addProfile(): void {
    this.profiles.push({ network: "", url: "", icon: "" });
    this.touch();
  }

  public deleteProfile(index: number): void {
    this.profiles.splice(index, 1);
    this.touch();
  }

  /** Array order is the order the links are listed under "Contact". */
  public moveProfile(index: number, delta: number): void {
    const target = index + delta;
    if (target < 0 || target >= this.profiles.length) {
      return;
    }
    const [profile] = this.profiles.splice(index, 1);
    this.profiles.splice(target, 0, profile);
    this.touch();
  }

  // ---------------------------------------------------------------- companies

  public get companies(): Array<IEditableCompany> {
    return this.resume?.work ?? [];
  }

  /**
   * The id is minted here, at creation, rather than on save: an entry without one is an
   * error, and there is no later moment guaranteed to happen. Nothing about the blank entry
   * feeds into it, so minting this early costs nothing.
   */
  public addCompany(): IEditableCompany {
    const company: IEditableCompany = { id: newWorkId(), company: "", position: "", startDate: "", endDate: "", summary: "", highlights: [], skills: [] };
    this.companies.unshift(company);
    this.touch();
    return company;
  }

  /**
   * The copy is a new entry and gets a new id. `structuredClone` would otherwise carry the
   * original's across, which is the one way the editor could manufacture the duplicate that
   * `issues` exists to catch.
   */
  public duplicateCompany(index: number): void {
    const copy = structuredClone(this.companies[index]);
    copy.company = `${copy.company} (copy)`;
    copy.id = newWorkId();
    for (const position of copy.positions ?? []) {
      position.id = newWorkId();
    }
    this.companies.splice(index + 1, 0, copy);
    this.touch();
  }

  public deleteCompany(index: number): void {
    this.companies.splice(index, 1);
    this.touch();
  }

  /**
   * Array order is display order, and the first three entries sit above the
   * "Show the whole history" fold, so moving to the top is its own operation.
   */
  public moveCompany(index: number, delta: number): void {
    const target = index + delta;
    if (target < 0 || target >= this.companies.length) {
      return;
    }
    const [company] = this.companies.splice(index, 1);
    this.companies.splice(target, 0, company);
    this.touch();
  }

  public moveCompanyToTop(index: number): void {
    const [company] = this.companies.splice(index, 1);
    this.companies.unshift(company);
    this.touch();
  }

  // ---------------------------------------------------------------- positions

  /**
   * Turns a single-role company into one holding `positions`, its role becoming the first.
   *
   * The role keeps the entry's id and the company is given a new one. Whatever already
   * refers to the entry by id -- a group in `linkedin.config.json`, a JSON-LD node -- means
   * the role, which is the part that has a title and dates, so that is what the id stays
   * with. `remote`, `contract` and `personal` stay on the company, which positions inherit.
   */
  public splitIntoPositions(company: IEditableCompany): void {
    if (company.positions) {
      return;
    }
    const { position = "", startDate = "", endDate = "", summary, website, highlights, skills, showOnShort, notable } = company;
    const role: IEditableRole = { id: company.id, position, startDate, endDate, summary, website, highlights, skills, showOnShort, notable };
    /** `JSON.stringify` drops the undefined ones, so a field the role never had is not written. */
    for (const field of ROLE_FIELDS) {
      company[field] = undefined;
    }
    company.id = newWorkId();
    company.positions = [role];
    this.touch();
  }

  /** Newest first, as roles are listed, so a new one goes on top with a fresh id. */
  public addPosition(company: IEditableCompany): void {
    (company.positions ??= []).unshift({ id: newWorkId(), position: "", startDate: "", endDate: "", summary: "", highlights: [], skills: [] });
    this.touch();
  }

  /**
   * The last position cannot be deleted: a company with an empty `positions` array has no
   * role at all, which the schema rejects. Delete the company instead.
   */
  public deletePosition(company: IEditableCompany, index: number): void {
    if (!company.positions || company.positions.length <= 1) {
      return;
    }
    company.positions.splice(index, 1);
    this.touch();
  }

  public movePosition(company: IEditableCompany, index: number, delta: number): void {
    const positions = company.positions;
    const target = index + delta;
    if (!positions || target < 0 || target >= positions.length) {
      return;
    }
    const [position] = positions.splice(index, 1);
    positions.splice(target, 0, position);
    this.touch();
  }

  // ------------------------------------------------------------------- skills

  public get skills(): Array<IEditableSkill> {
    return this.resume?.skills ?? [];
  }

  public get categories(): Array<string> {
    return this.resume?.skillCategories ?? [];
  }

  /**
   * The one place a priority is written, because it is the one place the number/string
   * distinction goes wrong. `<input type="number">` still reports `element.value` as a
   * string, and letting that reach the model is how two skills came to carry `"1.8"`
   * rather than `1.8` in the document.
   *
   * A blank or half-typed box is left alone rather than coerced. `Number("")` is 0, and 0
   * is meaningful -- the resume sorts a falsy priority last -- so reading an emptied field
   * as zero would silently demote the skill mid-keystroke.
   */
  public setSkillPriority(skill: IEditableSkill, raw: string): void {
    const priority = Number(raw);
    if (!raw.trim() || Number.isNaN(priority)) {
      return;
    }
    skill.priority = priority;
    this.touch();
  }

  /**
   * Lowercase name *and* alias to skill, mirroring how `History` resolves the names in
   * `work[].skills`. Later entries overwrite earlier ones there, and here, so that the
   * editor reports exactly what the resume would render.
   */
  public get skillsByKey(): Map<string, IEditableSkill> {
    const byKey = new Map<string, IEditableSkill>();
    for (const skill of this.skills) {
      byKey.set(skill.name.toLowerCase(), skill);
      for (const alias of skill.aliases ?? []) {
        byKey.set(alias.toLowerCase(), skill);
      }
    }
    return byKey;
  }

  /** Every name a company may legally reference, for the skill pickers. */
  public get selectableSkillNames(): Array<string> {
    return [...new Set(this.skills.flatMap((skill) => [skill.name, ...(skill.aliases ?? [])]))].sort((a, b) => a.localeCompare(b));
  }

  /**
   * `work[].skills` holds skill *names*, not ids, so renaming a skill without rewriting
   * those references leaves every company pointing at a name that no longer resolves --
   * which the resume renders as nothing at all. Matching is case-insensitive because the
   * data is full of "Javascript"/"JavaScript" style mismatches; the reference is rewritten
   * to the new canonical spelling either way.
   *
   * Used for both a skill's `name` and any of its aliases: `work[].skills` may reference
   * either, so both need rewriting when they change.
   */
  public renameSkillReferences(from: string, to: string): number {
    const fromKey = from.toLowerCase();
    let changed = 0;
    for (const role of this.companies.flatMap(rolesOf)) {
      const skills = role.skills;
      if (!skills) {
        continue;
      }
      for (let i = 0; i < skills.length; i++) {
        if (skills[i].toLowerCase() === fromKey) {
          // splice rather than `skills[i] = to`: an index write is not observed
          skills.splice(i, 1, to);
          changed++;
        }
      }
    }
    if (changed > 0) {
      this.touch();
    }
    return changed;
  }

  /** Companies with a role whose `skills` name this exact string, by name or alias. */
  public companiesUsingName(name: string): Array<string> {
    const key = name.toLowerCase();
    return this.companies.filter((company) => rolesOf(company).some((role) => (role.skills ?? []).some((existing) => existing.toLowerCase() === key))).map((company) => company.company);
  }

  public companiesUsingSkill(skill: IEditableSkill): Array<string> {
    const keys = new Set([skill.name.toLowerCase(), ...(skill.aliases ?? []).map((alias) => alias.toLowerCase())]);
    return this.companies.filter((company) => rolesOf(company).some((role) => (role.skills ?? []).some((name) => keys.has(name.toLowerCase())))).map((company) => company.company);
  }

  /**
   * The roles that list this skill, by name or by any alias, in `work[]` order.
   * `ordinal` is the company's number on the companies tab, which is what tells apart two
   * entries with the same company, position and dates. `via` is the alias as the entry
   * spells it when that is what matched, and null when the entry uses the name. Matching
   * ignores case, as `History` does.
   */
  public positionsUsingSkill(skill: IEditableSkill): Array<ISkillUse> {
    const name = skill.name.toLowerCase();
    const aliases = new Set((skill.aliases ?? []).map((alias) => alias.toLowerCase()));
    const uses: Array<ISkillUse> = [];
    this.companies.forEach((company, index) => {
      for (const role of rolesOf(company)) {
        const listed = role.skills ?? [];
        if (listed.some((entry) => entry.toLowerCase() === name)) {
          uses.push({ company, role, ordinal: index + 1, via: null });
        } else {
          const alias = listed.find((entry) => aliases.has(entry.toLowerCase()));
          if (alias !== undefined) {
            uses.push({ company, role, ordinal: index + 1, via: alias });
          }
        }
      }
    });
    return uses;
  }

  public skillsUsingCategory(category: string): Array<string> {
    return this.skills.filter((skill) => skill.categories.includes(category)).map((skill) => skill.name);
  }

  // --------------------------------------------------------------- validation

  public get issues(): Array<IIssue> {
    if (!this.resume) {
      return [];
    }
    const issues: Array<IIssue> = [];
    const byKey = this.skillsByKey;

    const basics = this.basics;
    if (!basics.name.trim()) {
      issues.push({ level: "error", message: "Basics: name is required -- it is the resume's heading" });
    }
    if (basics.email && !EMAIL.test(basics.email.trim())) {
      issues.push({ level: "warning", message: `Basics: email does not look like an address ("${basics.email}")` });
    }
    if (!SITE_ROOT.test(basics.website ?? "")) {
      issues.push({ level: "error", message: `Basics: site root must be just http(s):// and a host, with no path and no trailing slash ("${basics.website ?? ""}")` });
    }
    for (const profile of this.profiles) {
      const label = profile.network || "(unnamed profile)";
      /**
       * A hard error rather than a warning: the contact template calls
       * `profile.url.replace(...)`, so a missing url throws while rendering.
       */
      if (!profile.url?.trim()) {
        issues.push({ level: "error", message: `Profile "${label}": url is required` });
      }
      if (!profile.network.trim()) {
        issues.push({ level: "warning", message: `A profile has no network name, so its link shows no text on screen ("${profile.url}")` });
      }
    }

    /**
     * Counted up front so both entries in a colliding pair are reported, rather than only
     * whichever one is reached second. Company and position ids are one space: a position
     * is referred to by id exactly as a single-role company is.
     */
    const idCounts = new Map<string, number>();
    for (const holder of this.companies.flatMap((company) => [company, ...(company.positions ?? [])])) {
      if (holder.id) {
        idCounts.set(holder.id, (idCounts.get(holder.id) ?? 0) + 1);
      }
    }

    for (const company of this.companies) {
      const label = company.company || "(unnamed company)";
      if (!company.company.trim()) {
        issues.push({ level: "error", message: `A company has no name` });
      }
      /**
       * Both hard errors. An id is a permanent reference: a missing one leaves the entry
       * unaddressable, and a shared one silently points two references at the same place.
       * Neither is repairable from the editor -- the id is not editable -- so a save that
       * carried either forward would write a document the schema rejects.
       */
      if (!company.id?.trim()) {
        issues.push({ level: "error", message: `${label}: has no id` });
      } else if ((idCounts.get(company.id) ?? 0) > 1) {
        issues.push({ level: "error", message: `${label}: shares its id "${company.id}" with another entry` });
      }
      if (company.positions?.length === 0) {
        issues.push({ level: "error", message: `${label}: holds no positions` });
      }
      for (const role of rolesOf(company)) {
        /** A position is named by its title as well, since its company has several. */
        const where = company.positions ? `${label} — ${role.position || "(untitled position)"}` : label;
        if (company.positions) {
          if (!role.id?.trim()) {
            issues.push({ level: "error", message: `${where}: has no id` });
          } else if ((idCounts.get(role.id) ?? 0) > 1) {
            issues.push({ level: "error", message: `${where}: shares its id "${role.id}" with another entry` });
          }
        }
        if (!(role.position ?? "").trim()) {
          issues.push({ level: "error", message: `${where}: position is required` });
        }
        for (const [field, value] of [
          ["startDate", role.startDate ?? ""],
          ["endDate", role.endDate ?? ""],
        ] as const) {
          /**
           * A warning, not an error. Nothing parses these -- the view interpolates them
           * as text -- and the real resume deliberately carries "2017-09 (intermittent)".
           * Worth flagging for consistency, not worth blocking a save over.
           */
          const allowsPresent = field === "endDate";
          if (!MONTH.test(value) && !(allowsPresent && PRESENT.test(value))) {
            issues.push({ level: "warning", message: `${where}: ${field} is not YYYY-MM${allowsPresent ? ' or "Present"' : ""} ("${value}")` });
          }
        }
        /**
         * The resume resolves these with a non-null assertion, so an unknown name renders
         * `undefined` rather than failing loudly. Treat it as a hard error here instead.
         */
        for (const name of role.skills ?? []) {
          if (!byKey.has(name.toLowerCase())) {
            issues.push({ level: "error", message: `${where}: references unknown skill "${name}"` });
          }
        }
      }
    }

    const seen = new Map<string, string>();
    for (const skill of this.skills) {
      if (!skill.name.trim()) {
        issues.push({ level: "error", message: "A skill has no name" });
      }
      for (const key of [skill.name, ...(skill.aliases ?? [])]) {
        const lower = key.toLowerCase();
        const owner = seen.get(lower);
        if (owner !== undefined && owner !== skill.name) {
          issues.push({ level: "warning", message: `"${key}" is claimed by both "${owner}" and "${skill.name}"; the later one wins` });
        }
        seen.set(lower, skill.name);
      }
      for (const category of skill.categories) {
        if (!this.categories.includes(category)) {
          issues.push({ level: "warning", message: `${skill.name}: category "${category}" is not in skillCategories, so it will not be shown` });
        }
      }
    }

    for (const category of this.categories) {
      if (this.skillsUsingCategory(category).length === 0) {
        issues.push({ level: "warning", message: `Category "${category}" has no skills` });
      }
    }

    return issues;
  }

  public get errors(): Array<IIssue> {
    return this.issues.filter((issue) => issue.level === "error");
  }

  public get warnings(): Array<IIssue> {
    return this.issues.filter((issue) => issue.level === "warning");
  }
}

export const adminStore = new AdminStore();
