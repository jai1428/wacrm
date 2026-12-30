import Image from "next/image";
import { cn } from "@/lib/utils";
import { BRAND } from "@/lib/brand";

/**
 * Metawox brand marks. Rules live in the Metawox brand design system:
 * - Light mode: the full logo lockup (3D "M" + wordmark artwork).
 * - Dark mode: the mark's soft white shadow halos on dark grounds, so
 *   we show the white icon tile + a text wordmark instead.
 * Brand text colours come from --brand-blue / --brand-green, which
 * switch to lighter values in dark mode (see globals.css).
 */

/** The app icon tile: the "M" mark on a white rounded square. */
export function BrandTile({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <Image
      src={BRAND.logo.icon192}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      priority
      className={cn("shrink-0 rounded-[22.5%] ring-1 ring-border", className)}
    />
  );
}

/** Two-colour text wordmark: "Meta" in brand blue, "wox" in brand green. */
export function BrandWordmark({ className }: { className?: string }) {
  return (
    <span className={cn("font-bold tracking-tight", className)}>
      <span className="text-brand-blue">Meta</span>
      <span className="text-brand-green">wox</span>
    </span>
  );
}

/** Compact lockup for the sidebar and headers: tile + wordmark. */
export function BrandLockup({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <span className={cn("flex items-center gap-2", className)}>
      <BrandTile size={size} />
      <BrandWordmark className="text-base" />
    </span>
  );
}

/**
 * Hero logo for sign-in / sign-up pages: the full artwork in light
 * mode, the tile + wordmark lockup in dark mode.
 */
export function BrandHeroLogo({ className }: { className?: string }) {
  return (
    <div className={cn("flex justify-center", className)}>
      <Image
        src={BRAND.logo.light}
        alt={BRAND.name}
        width={1200}
        height={202}
        priority
        className="h-10 w-auto dark:hidden"
      />
      <span className="hidden items-center gap-3 dark:flex">
        <BrandTile size={40} />
        <BrandWordmark className="text-2xl" />
        <span className="sr-only">{BRAND.name}</span>
      </span>
    </div>
  );
}
