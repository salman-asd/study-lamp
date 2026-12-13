/**
 * One lowlight instance shared by the editor and the code-block node view, plus
 * the language list used by the picker (v11.3 N4).
 */
import { common, createLowlight } from "lowlight";

export const lowlight = createLowlight(common);

/** Languages registered by lowlight's `common` bundle, sorted for the picker. */
export const NOTE_LANGUAGES: string[] = lowlight
  .listLanguages()
  .filter((language) => language !== "plaintext")
  .sort((a, b) => a.localeCompare(b));

export const LANGUAGE_LABELS: Record<string, string> = {
  bash: "Bash",
  c: "C",
  cpp: "C++",
  csharp: "C#",
  css: "CSS",
  diff: "Diff",
  go: "Go",
  graphql: "GraphQL",
  ini: "INI",
  java: "Java",
  javascript: "JavaScript",
  json: "JSON",
  kotlin: "Kotlin",
  less: "Less",
  lua: "Lua",
  makefile: "Makefile",
  markdown: "Markdown",
  objectivec: "Objective-C",
  perl: "Perl",
  php: "PHP",
  php_template: "PHP template",
  plaintext: "Plain text",
  python: "Python",
  python_repl: "Python REPL",
  r: "R",
  ruby: "Ruby",
  rust: "Rust",
  scss: "SCSS",
  shell: "Shell",
  sql: "SQL",
  swift: "Swift",
  typescript: "TypeScript",
  xml: "HTML/XML",
  yaml: "YAML",
};

export function languageLabel(value: string | null | undefined): string {
  if (!value) return "Plain text";
  return LANGUAGE_LABELS[value] ?? value;
}
