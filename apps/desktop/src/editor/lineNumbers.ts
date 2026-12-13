/**
 * The numbers of the lines of the editor.
 *
 * The choice belongs to the whole application and not to a single document,
 * therefore it is kept in the storage of the browser and survives the restart.
 */

/** Where the choice of the line numbers is kept. */
const STORAGE_KEY = "mcpad.lineNumbers";

/** The value that is kept: everything but `0` shows the numbers. */
export function parseLineNumbers(raw: string | null): boolean {
  return raw !== "0";
}

/** Reads the choice of the previous run. */
export function readLineNumbers(): boolean {
  try {
    return parseLineNumbers(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    // A machine that forbids the storage simply shows the numbers.
    return true;
  }
}

/** Keeps the choice for the next run. */
export function saveLineNumbers(on: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, on ? "1" : "0");
  } catch {
    // The choice is lost, the editor still works.
  }
}
