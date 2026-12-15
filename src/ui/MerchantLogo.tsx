import { useState, type ReactNode } from "react";
import { logoFor } from "./logos.ts";

/**
 * A merchant's real logo in place of the category icon, when Folio has one; otherwise `fallback`
 * (the icon it would have shown). A logo that fails to load falls back too, so a row never shows
 * a broken image. Tiles fill the square; full-colour logos sit on a white plate.
 */
export function MerchantLogo({ merchant, className = "", fallback, children }: { merchant: string | null | undefined; className?: string; fallback: ReactNode; children?: ReactNode }) {
  const logo = logoFor(merchant);
  const [failed, setFailed] = useState(false);
  if (!logo || failed) return <>{fallback}</>;
  return (
    <span className={`mlogo ${logo.kind} ${className}`}>
      <img src={logo.src} alt="" draggable={false} decoding="async" loading="lazy" onError={() => setFailed(true)} />
      {children}
    </span>
  );
}
