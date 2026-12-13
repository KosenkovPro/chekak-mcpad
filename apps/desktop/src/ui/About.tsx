/**
 * The section "О программе" of the settings.
 *
 * The shell names the version of the build and the language of the interface;
 * the section only writes them down in that language. The address of the
 * support is the one part that answers a click: it opens the mail client of
 * the system and closes the settings.
 */

import { useEffect, useId, useState } from "react";

import { bridge } from "../bridge/index.ts";
import type { AppInfo } from "../bridge/index.ts";
import { aboutSection } from "./about.ts";

export interface AboutProps {
  /** The user is done with the settings. */
  onClose: () => void;
}

/** The section "О программе" of the settings. */
export function About({ onClose }: AboutProps) {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const caption = useId();

  // The shell answers when the section appears, so the settings open at once.
  useEffect(() => {
    let alive = true;
    void bridge
      .appInfo()
      .then((answer) => {
        if (alive) setInfo(answer);
      })
      .catch(() => {
        // A shell that cannot answer leaves the section out.
      });
    return () => {
      alive = false;
    };
  }, []);

  if (!info) return null;

  const section = aboutSection(info.locale, info.version);
  return (
    <div className="app-about" role="group" aria-labelledby={caption}>
      <div className="app-menu-caption" id={caption}>
        {section.title}
      </div>
      {section.lines.map((line) => {
        const link = line.link;
        return (
          <div className="app-about-line" key={line.label}>
            {line.label}{" "}
            {link ? (
              <button
                type="button"
                role="menuitem"
                className="app-about-link"
                onClick={() => {
                  onClose();
                  void bridge.openLink(link);
                }}
              >
                {line.value}
              </button>
            ) : (
              line.value
            )}
          </div>
        );
      })}
    </div>
  );
}
