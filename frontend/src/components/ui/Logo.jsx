/** Eden.xi Ξ leaf. The image lives at public/logo.svg: replace that file to change it everywhere. */
export default function Logo({ size = 32, withText = true, sub }) {
  return (
    <div className="flex items-center gap-2.5">
      <img
        src="/logo.svg"
        width={size}
        height={size}
        alt="Eden.xi"
        className="drop-shadow-[0_0_10px_rgba(14,165,233,0.55)]"
      />
      {withText && (
        <div className="leading-tight">
          <div className="text-[15px] font-semibold tracking-tight text-white">
            Eden<span className="text-accent-2">.xi</span>
          </div>
          {sub && <div className="text-[11px] uppercase tracking-[0.18em] text-slate-500">{sub}</div>}
        </div>
      )}
    </div>
  );
}
