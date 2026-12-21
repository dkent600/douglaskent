import { customElement } from "aurelia";

import { adminStore, type IEditableCompany, type IEditableRole, rolesOf } from "../admin-store";

import template from "./companies-editor.html";
import { RoleEditor } from "./role-editor";

@customElement({ name: "companies-editor", template, dependencies: [RoleEditor] })
export class CompaniesEditor {
  readonly store = adminStore;

  /** Index of the row open for editing; only one at a time, given 34 of them. */
  editing: number | null = null;

  /** Second click confirms a delete, so there is no modal to build. */
  confirmingDelete: number | null = null;

  toggle(index: number): void {
    this.editing = this.editing === index ? null : index;
    this.confirmingDelete = null;
  }

  add(): void {
    this.store.addCompany();
    this.editing = 0;
    this.confirmingDelete = null;
  }

  duplicate(index: number): void {
    this.store.duplicateCompany(index);
    this.editing = index + 1;
  }

  requestDelete(index: number): void {
    this.confirmingDelete = this.confirmingDelete === index ? null : index;
  }

  confirmDelete(index: number): void {
    this.store.deleteCompany(index);
    this.confirmingDelete = null;
    this.editing = null;
  }

  move(index: number, delta: number): void {
    this.store.moveCompany(index, delta);
    this.editing = this.editing === index ? index + delta : this.editing;
  }

  moveToTop(index: number): void {
    this.store.moveCompanyToTop(index);
    this.editing = this.editing === index ? 0 : this.editing;
  }

  summarise(role: IEditableRole): string {
    const dates = [role.startDate, role.endDate].filter(Boolean).join(" – ");
    return dates || "no dates";
  }

  /** The months a company's positions cover, from the earliest start to the latest end. */
  span(company: IEditableCompany): string {
    const roles = rolesOf(company);
    const starts = roles
      .map((role) => role.startDate)
      .filter(Boolean)
      .sort();
    const ends = roles.map((role) => role.endDate).filter(Boolean);
    const end = ends.find((value) => /^present$/i.test(value)) ?? ends.sort().at(-1);
    return [starts[0], end].filter(Boolean).join(" – ") || "no dates";
  }
}
