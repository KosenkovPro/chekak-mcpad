/**
 * The words of the section "О программе" of the settings.
 *
 * The section is the one place of the interface that follows the language of
 * the configuration, so its words live here and can be tested without a window.
 */

import { SUPPORT_EMAIL, SUPPORT_LINK } from "./links.ts";

/** One line of the section: what stands before the value, and the value. */
export interface AboutLine {
  /** The words before the value. */
  label: string;
  /** The value itself. */
  value: string;
  /** The address the value opens, when it is a link. */
  link?: string;
}

/** The section as the settings show it. */
export interface AboutSection {
  /** The name of the section. */
  title: string;
  /** The lines, in the order they stand in. */
  lines: AboutLine[];
}

/** The section in the language of the interface, with the version of the build. */
export function aboutSection(locale: string, version: string): AboutSection {
  if (locale === "en") {
    return {
      title: "About",
      lines: [
        { label: "Developer:", value: "Kosenkov Ivan" },
        { label: "Support:", value: SUPPORT_EMAIL, link: SUPPORT_LINK },
        { label: "Version:", value: version },
      ],
    };
  }

  return {
    title: "О программе",
    lines: [
      { label: "Разработчик:", value: "Косенков Иван" },
      { label: "Написать разработчику:", value: SUPPORT_EMAIL, link: SUPPORT_LINK },
      { label: "Версия программы:", value: version },
    ],
  };
}
