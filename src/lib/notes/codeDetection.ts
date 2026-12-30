/**
 * Language detection for code blocks created from selected or pasted text.
 * Uses lowlight's highlightAuto restricted to a likely-language subset and
 * returns `null` (Plain text) whenever confidence is too low.
 */

import { Fragment, Slice, type Node as PMNode } from "@tiptap/pm/model";
import { lowlight } from "./codeLanguages";

/**
 * Curated subset of likely languages for auto-detection.
 * Order matters on ties in lowlight's highlightAuto (first wins), so common
 * languages like sql and javascript precede noisier/overlapping grammars.
 */
export const DETECTABLE_LANGUAGES = [
  "sql",
  "javascript",
  "typescript",
  "python",
  "json",
  "css",
  "xml",
  "yaml",
  "markdown",
  "graphql",
  "bash",
  "java",
  "cpp",
  "c",
  "go",
  "rust",
  "csharp",
] as const;

export const MIN_DETECTION_CHARS = 8;
export const MIN_DETECTION_RELEVANCE = 4;

const LANGUAGE_ALIASES: Record<string, string> = {
  html: "xml",
  xhtml: "xml",
  svg: "xml",
  js: "javascript",
  jsx: "javascript",
  ts: "typescript",
  tsx: "typescript",
  yml: "yaml",
  md: "markdown",
  sh: "bash",
  zsh: "bash",
  gql: "graphql",
};

export function normalizeDetectedLanguage(language: string | null | undefined): string | null {
  if (!language) return null;
  const lower = language.trim().toLowerCase();
  if (!lower || lower === "plaintext" || lower === "text") return null;
  return LANGUAGE_ALIASES[lower] ?? lower;
}

/**
 * Detects a likely language for `code` using lowlight's highlightAuto limited
 * to `DETECTABLE_LANGUAGES`. Returns `null` (Plain text) if input is too short
 * or relevance is below the confidence threshold.
 */
export function detectCodeLanguage(code: string): string | null {
  const trimmed = code.trim();
  if (trimmed.length < MIN_DETECTION_CHARS) return null;

  const looksLikeJava =
    /\bSystem\.out\b|\bString\s*\[\s*\]|\bboolean\b|\b(?:extends|implements)\s+[A-Za-z_$]/.test(code);
  if (looksLikeJava && /\b(?:class|public\s+static\s+void\s+main|import\s+java\.)\b/.test(code)) {
    return "java";
  }
  if (
    !looksLikeJava &&
    (/\b(?:namespace\s+[A-Za-z_][\w.]*|using\s+System(?:\.\w+)*\s*;)/.test(code) ||
      /\bpublic\s+class\s+[A-Za-z_]\w*/.test(code) ||
      /\b(?:private|public|protected|internal)\s+(?:static\s+)?(?:void|string|int|bool|Task|async)\b/.test(
        code,
      ))
  ) {
    return "csharp";
  }
  if (
    /^\s*(?:--.*\n|\s)*(?:SELECT\b[\s\S]+\bFROM\b|CREATE\s+(?:OR\s+ALTER\s+)?PROC(?:EDURE)?\b)/i.test(
      code,
    )
  ) {
    return "sql";
  }
  if (
    /^\s*(?:export\s+)?interface\s+[A-Za-z_$][\w$]*(?:<[^>]+>)?(?:\s+extends\s+[^{]+)?\s*\{/m.test(
      code,
    ) ||
    /^\s*(?:export\s+)?type\s+[A-Za-z_$][\w$]*(?:<[^>]+>)?\s*=/m.test(code) ||
    /\b(?:const|let)\s+[A-Za-z_$][\w$]*\s*:\s*[A-Za-z_$][\w$<>\[\]|&\s]*=/.test(code) ||
    /\b(?:function|async\s+function)\s+[A-Za-z_$][\w$]*\s*(?:<[^>]+>)?\([^)]*:\s*[A-Za-z_${[][\s\S]*?\)(?:\s*:\s*[A-Za-z_$][\w$<>\[\]|&\s]*)?\s*\{/.test(
      code,
    ) ||
    /\)\s*:\s*(?:Promise|Record|Partial|Required|Readonly|Array|string|number|boolean|void|never|unknown|any)\b/.test(
      code,
    )
  ) {
    return "typescript";
  }

  const result = lowlight.highlightAuto(code, { subset: [...DETECTABLE_LANGUAGES] });
  const relevance = result.data?.relevance ?? 0;
  if (relevance < MIN_DETECTION_RELEVANCE) return null;

  return normalizeDetectedLanguage(result.data?.language);
}

function mapFragmentForLanguageDetection(fragment: Fragment): {
  fragment: Fragment;
  changed: boolean;
} {
  let changed = false;
  const children: PMNode[] = [];

  for (let i = 0; i < fragment.childCount; i += 1) {
    const child = fragment.child(i);
    if (child.type.name === "codeBlock") {
      const hasLanguage = typeof child.attrs.language === "string" && child.attrs.language.length > 0;
      const isLocked = Boolean(child.attrs.languageLocked);
      if (!hasLanguage && !isLocked && child.textContent.trim().length > 0) {
        const detected = detectCodeLanguage(child.textContent);
        if (detected) {
          children.push(
            child.type.create(
              { ...child.attrs, language: detected },
              child.content,
              child.marks,
            ),
          );
          changed = true;
          continue;
        }
      }
      children.push(child);
      continue;
    }

    if (child.content.childCount > 0) {
      const mapped = mapFragmentForLanguageDetection(child.content);
      if (mapped.changed) {
        children.push(child.copy(mapped.fragment));
        changed = true;
        continue;
      }
    }
    children.push(child);
  }

  return changed ? { fragment: Fragment.from(children), changed: true } : { fragment, changed: false };
}

/**
 * Auto-detects languages for any unlocked code blocks without an explicit
 * language inside a pasted ProseMirror Slice. Never overrides an existing language.
 */
export function detectLanguagesInPastedSlice(slice: Slice): Slice {
  const mapped = mapFragmentForLanguageDetection(slice.content);
  if (!mapped.changed) return slice;
  return new Slice(mapped.fragment, slice.openStart, slice.openEnd);
}
