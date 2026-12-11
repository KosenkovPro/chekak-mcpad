/**
 * The text the way CodeMirror keeps it.
 *
 * CodeMirror splits a text at every `\r\n`, `\r` and `\n` and joins the lines
 * with a single `\n`, so a note that reaches the editor with carriage returns
 * holds fewer characters than the text it came from. Every place in the text
 * has to be read from this one, otherwise a place that counts the carriage
 * returns points into the wrong line, or past the end of the note.
 */
export function editorText(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}
