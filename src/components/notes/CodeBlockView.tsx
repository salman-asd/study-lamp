"use client";

import * as React from "react";
import { NodeViewContent, NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { LANGUAGE_LABELS, NOTE_LANGUAGES } from "@/lib/notes/codeLanguages";

/**
 * Code block node view (v11.3 N4): a language picker and a copy button, while
 * the text itself stays a normal editable ProseMirror block.
 */
export function CodeBlockView({ node, updateAttributes }: NodeViewProps) {
  const language = typeof node.attrs.language === "string" ? node.attrs.language : "";
  const [copied, setCopied] = React.useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(node.textContent);
      setCopied(true);
      toast.success("Code copied");
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy the code");
    }
  };

  return (
    <NodeViewWrapper className="sl-codeblock">
      <div className="sl-codeblock-bar" contentEditable={false}>
        <select
          value={language}
          onChange={(event) => updateAttributes({ language: event.target.value || null })}
          aria-label="Code language"
        >
          <option value="">Plain text</option>
          {NOTE_LANGUAGES.map((item) => (
            <option key={item} value={item}>
              {LANGUAGE_LABELS[item] ?? item}
            </option>
          ))}
        </select>
        <button type="button" className="sl-codeblock-copy" onClick={() => void copy()} aria-label="Copy code">
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre>
        <NodeViewContent<"code"> as="code" />
      </pre>
    </NodeViewWrapper>
  );
}
