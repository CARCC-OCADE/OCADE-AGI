import type { ReactNode } from "react";
import type { LegalBlock } from "../lib/legal/legal-content";

/** Renders extracted legal paragraphs, keeping consecutive list items together in document order. */
export function LegalBlocks({ blocks }: { blocks: readonly LegalBlock[] }) {
  const nodes: ReactNode[] = [];
  let run: LegalBlock[] = [];
  const flush = (key: number) => {
    if (run.length === 0) return;
    nodes.push(
      <ul key={`ul-${key}`} className="list-disc space-y-2 pl-5">
        {run.map((item, i) => (
          <li key={i}>{item.text}</li>
        ))}
      </ul>,
    );
    run = [];
  };
  blocks.forEach((block, index) => {
    if (block.kind === "li") {
      run.push(block);
      return;
    }
    flush(index);
    nodes.push(<p key={index}>{block.text}</p>);
  });
  flush(blocks.length);
  return <>{nodes}</>;
}
