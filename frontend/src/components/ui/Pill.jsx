import { STAGE_STYLES } from "../../lib/format.js";

export function Pill({ className = "", children, title }) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${className}`}
    >
      {children}
    </span>
  );
}

export function StagePill({ stage }) {
  const s = STAGE_STYLES[stage] ?? STAGE_STYLES.Cold;
  return (
    <Pill className={s.pill}>
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
      {stage}
    </Pill>
  );
}
