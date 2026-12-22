"use client";

import { type MouseEvent, type ReactNode, useState } from "react";

export function CopyButton({
  text,
  children = "Copy",
}: {
  readonly text: string;
  readonly children?: ReactNode;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <button type="button" className="button" onClick={copy}>
      {copied ? "Copied" : children}
    </button>
  );
}

/** Handles the copy buttons inside rendered Markdown. */
export function CopyButtons({ children }: { readonly children: ReactNode }) {
  async function copy(event: MouseEvent<HTMLDivElement>) {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest("button[data-copy]");
    const code = button?.closest("figure")?.querySelector("code");
    if (!button || !code) return;
    await navigator.clipboard.writeText(code.textContent ?? "");
    button.textContent = "Copied";
    setTimeout(() => (button.textContent = "Copy"), 2000);
  }

  return <div onClick={copy}>{children}</div>;
}
