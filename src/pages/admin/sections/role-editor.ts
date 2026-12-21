import { bindable, customElement } from "aurelia";

import { adminStore, type IEditableRole } from "../admin-store";

import template from "./role-editor.html";

/**
 * The fields of one role: title, dates, website, summary, highlights and skills.
 *
 * Bound to a single-role company, which holds its role's fields itself, or to one of a
 * company's `positions`. The companies editor keeps what belongs to the company -- its
 * name, its flags, its place in the list -- and hands each role to one of these.
 */
@customElement({ name: "role-editor", template })
export class RoleEditor {
  @bindable role!: IEditableRole;

  readonly store = adminStore;

  // ------------------------------------------------------------- highlights

  addHighlight(): void {
    (this.role.highlights ??= []).push("");
    this.store.touch();
  }

  removeHighlight(index: number): void {
    this.role.highlights?.splice(index, 1);
    this.store.touch();
  }

  moveHighlight(index: number, delta: number): void {
    const highlights = this.role.highlights;
    if (!highlights) {
      return;
    }
    const target = index + delta;
    if (target < 0 || target >= highlights.length) {
      return;
    }
    const [highlight] = highlights.splice(index, 1);
    highlights.splice(target, 0, highlight);
    this.store.touch();
  }

  // ----------------------------------------------------------------- skills

  /**
   * `work[].skills` are names the resume resolves against the skill list, so they are
   * only ever chosen from that list rather than typed.
   */
  toggleSkill(name: string): void {
    const skills = (this.role.skills ??= []);
    const at = skills.findIndex((existing) => existing.toLowerCase() === name.toLowerCase());
    if (at >= 0) {
      skills.splice(at, 1);
    } else {
      skills.push(name);
    }
    this.store.touch();
  }

  /**
   * Called from the template inside an array lambda rather than on its own: the array
   * drives re-evaluation, this only decides the answer.
   */
  isKnown(name: string): boolean {
    return this.store.skillsByKey.has(name.toLowerCase());
  }

  removeSkill(name: string): void {
    const skills = this.role.skills ?? [];
    const at = skills.indexOf(name);
    if (at >= 0) {
      skills.splice(at, 1);
      this.store.touch();
    }
  }
}
