/**
 * On-demand code formatting using Prettier (standalone + per-language plugins)
 * and sql-formatter, loaded exclusively via dynamic import() on first use so
 * the note page's initial JS bundle does not grow.
 */

import { languageLabel } from "./codeLanguages";
import { normalizeLineEndings } from "./codeBlockPaste";

export type FormatSupport =
  | { supported: true; engine: "prettier" | "sql-formatter" }
  | { supported: false; reason: string };

const PRETTIER_LANGUAGES = new Set([
  "javascript",
  "typescript",
  "json",
  "css",
  "xml",
  "html",
  "yaml",
  "markdown",
  "graphql",
]);

function formatXml(xml: string): string {
  const tokens = xml.match(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<\/?[^>]+>|[^<>]+/g);
  if (!tokens) throw new Error("Invalid XML");

  const stack: string[] = [];
  const lines: string[] = [];
  for (const raw of tokens) {
    if (raw.trim().length === 0) continue;
    const token = raw.trim();
    if (token.startsWith("</")) {
      const name = token.match(/^<\/([\w.:_-]+)/)?.[1];
      if (!name || stack.pop() !== name) throw new Error("Invalid XML");
      const indent = "  ".repeat(stack.length);
      const last = lines.at(-1);
      if (last?.startsWith(indent + "<") && !last.trimStart().startsWith("</")) {
        lines[lines.length - 1] = `${last}${token}`;
      } else {
        lines.push(`${indent}${token}`);
      }
      continue;
    }
    if (
      token.startsWith("<?") ||
      token.startsWith("<!") ||
      token.startsWith("<!--") ||
      token.startsWith("<![CDATA[")
    ) {
      lines.push(`${"  ".repeat(stack.length)}${token}`);
      continue;
    }
    if (token.startsWith("<")) {
      const name = token.match(/^<([\w.:_-]+)/)?.[1];
      if (!name) throw new Error("Invalid XML");
      lines.push(`${"  ".repeat(stack.length)}${token}`);
      if (!/\/>$/.test(token)) stack.push(name);
      continue;
    }
    const last = lines.at(-1);
    if (last && stack.length > 0 && last.trimStart().startsWith("<") && !last.trimStart().startsWith("</")) {
      lines[lines.length - 1] = `${last}${raw}`;
    } else {
      lines.push(`${"  ".repeat(stack.length)}${raw}`);
    }
  }
  if (stack.length > 0) throw new Error("Invalid XML");
  return lines.join("\n");
}

export function getFormatSupport(language: string | null | undefined): FormatSupport {
  const normalized = (language ?? "").trim().toLowerCase();
  if (!normalized || normalized === "plaintext") {
    return { supported: false, reason: "Select a supported language to format" };
  }
  if (normalized === "sql") {
    return { supported: true, engine: "sql-formatter" };
  }
  if (PRETTIER_LANGUAGES.has(normalized)) {
    return { supported: true, engine: "prettier" };
  }
  return {
    supported: false,
    reason: `Formatting is not available for ${languageLabel(normalized)}`,
  };
}

/**
 * Compact deterministic 64-bit FNV-1a hex digest used to detect whether
 * formatted code was edited before restoring the original text.
 */
export function hashCodeText(text: string): string {
  const normalized = normalizeLineEndings(text);
  let h1 = 0x811c9dc5;
  let h2 = 5381;
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 = (Math.imul(h2, 33) ^ ch) | 0;
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

export function isFormattedCodeEdited(
  currentText: string,
  formattedHash: string | null | undefined,
): boolean {
  if (typeof formattedHash !== "string" || formattedHash.length === 0) return false;
  return hashCodeText(currentText) !== formattedHash;
}

export async function formatCodeBlockText(
  code: string,
  language: string | null | undefined,
): Promise<string> {
  const lang = (language ?? "").trim().toLowerCase();
  const support = getFormatSupport(lang);
  if (!support.supported) {
    throw new Error(support.reason);
  }

  const normalized = normalizeLineEndings(code);

  if (lang === "sql") {
    const { format } = await import("sql-formatter");
    const dialects = ["transactsql", "sql", "postgresql", "mysql"] as const;
    let firstError: unknown;
    for (const language of dialects) {
      try {
        return normalizeLineEndings(format(normalized, { language })).replace(/\n$/, "");
      } catch (error) {
        firstError ??= error;
      }
    }
    const message = firstError instanceof Error ? firstError.message : "Invalid SQL";
    const location = message.match(/(?:line\s+(\d+).*column\s+(\d+)|at\s+line\s+(\d+)\s+column\s+(\d+))/i);
    if (location) {
      const line = location[1] ?? location[3];
      const column = location[2] ?? location[4];
      throw new Error(`Invalid SQL at line ${line}, column ${column}`);
    }
    throw firstError instanceof Error ? firstError : new Error(message);
  }

  const prettier = await import("prettier/standalone");
  let formatted: string;

  switch (lang) {
    case "javascript": {
      const [babel, estree] = await Promise.all([
        import("prettier/plugins/babel"),
        import("prettier/plugins/estree"),
      ]);
      formatted = await prettier.format(normalized, {
        parser: "babel",
        plugins: [babel.default ?? babel, estree.default ?? estree],
      });
      break;
    }
    case "typescript": {
      const [typescript, estree] = await Promise.all([
        import("prettier/plugins/typescript"),
        import("prettier/plugins/estree"),
      ]);
      formatted = await prettier.format(normalized, {
        parser: "typescript",
        plugins: [typescript.default ?? typescript, estree.default ?? estree],
      });
      break;
    }
    case "json": {
      const [babel, estree] = await Promise.all([
        import("prettier/plugins/babel"),
        import("prettier/plugins/estree"),
      ]);
      formatted = await prettier.format(normalized, {
        parser: "json",
        plugins: [babel.default ?? babel, estree.default ?? estree],
      });
      break;
    }
    case "css": {
      const postcss = await import("prettier/plugins/postcss");
      formatted = await prettier.format(normalized, {
        parser: "css",
        plugins: [postcss.default ?? postcss],
      });
      break;
    }
    case "xml":
      try {
        return formatXml(normalized).replace(/\n$/, "");
      } catch {
        throw new Error("Invalid XML");
      }
    case "html": {
      const html = await import("prettier/plugins/html");
      formatted = await prettier.format(normalized, {
        parser: "html",
        plugins: [html.default ?? html],
      });
      break;
    }
    case "yaml": {
      const yaml = await import("prettier/plugins/yaml");
      formatted = await prettier.format(normalized, {
        parser: "yaml",
        plugins: [yaml.default ?? yaml],
      });
      break;
    }
    case "markdown": {
      const markdown = await import("prettier/plugins/markdown");
      formatted = await prettier.format(normalized, {
        parser: "markdown",
        plugins: [markdown.default ?? markdown],
      });
      break;
    }
    case "graphql": {
      const graphql = await import("prettier/plugins/graphql");
      formatted = await prettier.format(normalized, {
        parser: "graphql",
        plugins: [graphql.default ?? graphql],
      });
      break;
    }
    default:
      throw new Error(`Formatting is not available for ${languageLabel(lang)}`);
  }

  return normalizeLineEndings(formatted).replace(/\n$/, "");
}
