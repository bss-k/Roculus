import { useRef, useState } from "react";

// A secret that is shown once (a new key or password), with a Copy button.
export function SecretField({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const field = useRef<HTMLInputElement>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied("yes");
    } catch {
      // Clipboard access can be refused; select the text so Ctrl/Cmd+C works instead.
      field.current?.select();
      setCopied("failed");
    }
  }

  return (
    <>
      <div className="key-reveal">
        <input ref={field} className="search mono key-field" readOnly value={value} aria-label={label} onFocus={(e) => e.currentTarget.select()} />
        <button type="button" className="btn-ghost" onClick={copy}>
          {copied === "yes" ? "Copied" : "Copy"}
        </button>
      </div>
      {copied === "failed" && <p className="muted">Couldn&apos;t use the clipboard; it&apos;s selected, press Ctrl/Cmd+C.</p>}
    </>
  );
}
