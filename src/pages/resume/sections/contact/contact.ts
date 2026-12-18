import { bindable, customElement, resolve } from "aurelia";

import { IBasics, IProfile, IResumeStore } from "../../../../stores/resume-store";

import template from "./contact.html";

@customElement({ name: "contact", template })
export class Contact {
  @bindable inline = false;
  @bindable expanded = false;
  readonly resumeStore = resolve(IResumeStore);
  readonly basics: IBasics = this.resumeStore.basics;
  /**
   * The links under "Contact": the email address first, then `basics.profiles`.
   *
   * The email link is built from `basics.email` rather than stored as a profile of its own,
   * so that the address is written in exactly one place. A blank address yields no link.
   */
  readonly profiles: Array<IProfile> = [...(this.basics.email ? [{ network: "Email", url: `mailto:${this.basics.email}`, icon: "fa-regular fa-envelope" }] : []), ...this.resumeStore.profiles];
}
