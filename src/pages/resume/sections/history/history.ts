import { bindable, customElement, resolve } from "aurelia";

import { hasPositions, positionsOf } from "../../../../../resume-work";
import { ICompany, IResumeStore, IRole, ISkill } from "../../../../stores/resume-store";

import template from "./history.html";

/**
 * `showingHighlights` is view state rather than resume data, so it has no place in
 * resume.json. Layer it on here, where the template binds to it.
 *
 * `websiteLabel` is the link text for a role's own website under a company that holds
 * several roles. A single-role company links its name instead, so it never reads this.
 */
type IRoleView = IRole & { showingHighlights: boolean; websiteLabel: string };

/**
 * A company and the roles held there.
 *
 * Every company has `roles`, so the template has one shape to render: a single-role company
 * is a company with one role, which is itself. `grouped` is whether the company holds a
 * `positions` array, and it is what decides the layout -- the company named once above its
 * roles, rather than under each role's title as a single-role company has always been.
 *
 * `showOnShort` is derived: a company is on the short resume when any of its roles is.
 */
interface ICompanyView {
  company: ICompany;
  grouped: boolean;
  showOnShort: boolean;
  roles: Array<IRoleView>;
}

/** The address without its scheme or trailing slash, which is all a reader needs to see. */
const websiteLabel = (url: string | undefined): string => (url ?? "").replace(/^https?:\/\//, "").replace(/\/$/, "");

@customElement({ name: "history", template })
export class History {
  @bindable expanded = false;
  showingEntireHistory = false;
  /**
   * How far down the open list the toggle sits. Purely the link's placement -- it says
   * nothing about which companies are recent history; `showOnShort` does that.
   */
  readonly toggleAfterIndex = 7;
  readonly skillByName: Map<string, ISkill> = new Map<string, ISkill>();
  readonly resumeStore = resolve(IResumeStore);
  readonly companies: Array<ICompanyView> = this.resumeStore.companies.map((company) => {
    const roles = positionsOf(company).map((role) => ({ ...(role as IRole), showingHighlights: false, websiteLabel: websiteLabel(role.website) }));
    return { company, grouped: hasPositions(company), showOnShort: roles.some((role) => role.showOnShort), roles };
  });
  /**
   * Where the short resume sends a reader for the rest of the history: the `Website` profile,
   * the same link Contact shows. Not `basics.website`, which is the site root that URLs are
   * constructed from. Without that profile the sentence is not shown.
   */
  readonly websiteUrl: string | undefined = this.resumeStore.profiles.find((profile) => profile.network === "Website")?.url;

  constructor() {
    /**
     * Key the skill element by its lowercase name and all its aliases.
     * If there is a circular reference here between
     * name and the alias, then what ever is the last one encountered
     * will be keyed by the duplicated skill name.
     */
    for (const skill of this.resumeStore.skills) {
      // will overwrite dups
      this.skillByName.set(skill.name.toLowerCase(), skill);
      const aliases = skill.aliases ?? [];
      /**
       * when the alias is referenced in a job, it will be
       * displayed using this skill.
       */
      for (const alias of aliases) {
        // will overwrite dups
        this.skillByName.set(alias.toLowerCase(), skill);
      }
    }
  }

  binding() {
    this.showingEntireHistory = this.expanded;
  }

  /**
   * The companies above the "Show the whole history" toggle.
   *
   * Closed, that is the recent-history selection, `showOnShort` -- the same selection the
   * short resume makes, so the complete resume opens on the same companies the short one
   * shows. Open, it is the first `toggleAfterIndex` companies, which is what keeps the
   * toggle where it has always sat: partway down rather than below the whole history,
   * where collapsing again would mean scrolling past all of it.
   *
   * The two cannot be the same rule. `showOnShort` is a filter over the full list, not a
   * prefix of it, so once every company is on the page the recent ones are scattered
   * through it and there is no one position that follows them. Splitting the open list by
   * the flag instead would put the toggle after the highest priorty, but only by reordering
   * the history around it, which is a worse trade than a positional cut.
   *
   * `WhichResumeOnly.isShort` is not consulted here: the short resume never shows the
   * toggle, so `showingEntireHistory` stays false there and it gets the closed list.
   */
  get companiesAboveToggle(): Array<ICompanyView> {
    return this.showingEntireHistory ? this.companies.slice(0, this.toggleAfterIndex) : this.companies.filter((c) => c.showOnShort);
  }

  /**
   * Empty when closed, so the companies the page is not showing are not in the DOM at all
   * rather than present and hidden by a collapse.
   */
  get companiesBelowToggle(): Array<ICompanyView> {
    return this.showingEntireHistory ? this.companies.slice(this.toggleAfterIndex) : [];
  }

  /**
   * The roles a company shows. Closed, that is only its `showOnShort` roles, the same
   * selection that put the company on the list; open, it is all of them. `showingEntire`
   * is passed in rather than read so the binding re-evaluates when it changes.
   */
  visibleRoles(view: ICompanyView, showingEntire: boolean): Array<IRoleView> {
    return showingEntire ? view.roles : view.roles.filter((role) => role.showOnShort);
  }

  companySkills(role: IRole, _skillByName: Map<string, ISkill>): Array<ISkill> {
    return (role.skills ?? [])
      .map((name: string) => {
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        return this.skillByName.get(name.toLowerCase())!;
      })
      .sort((a, b) => this.evaluateSkillName(a.name, b.name))
      .sort((a, b) => this.evaluateSkillPriority(a.priority, b.priority));
  }

  private evaluateSkillName(a: string, b: string, factor = 1) {
    if (!a && !b) {
      return 0;
    }

    if (!a) {
      return -factor;
    }
    if (!b) {
      return factor;
    }

    a = a.toLowerCase();
    b = b.toLowerCase();

    return a.localeCompare(b) * factor;
  }

  private evaluateSkillPriority(a: number, b: number, factor = 1) {
    /* whereever pririty is 0 or undefined, it goes last, otherwise is increasing */
    if (!a && !b) return -1;

    if (!a) return factor;
    if (!b) return -factor;

    return (a - b) * factor;
  }

  private toggleHighlights(role: IRoleView): void {
    role.showingHighlights = !role.showingHighlights;
  }
}
