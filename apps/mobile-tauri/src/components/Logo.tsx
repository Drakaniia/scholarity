export function LogoMark({ size = 30 }: { size?: number }) {
  return (
    <img src="/app-icon.png" alt="" width={size} height={size} className="shrink-0 rounded-[22%] object-cover" style={{ width: size, height: size }} />
  );
}

export function Logo() {
  return (
    <span className="inline-flex items-center gap-2">
      <LogoMark />
      <span className="font-display text-[21px] font-extrabold tracking-tight">Scholarity</span>
    </span>
  );
}
