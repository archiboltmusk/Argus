import { useState } from "react";
import { MonitorSmartphone, Smartphone } from "lucide-react";
import { APP_VERSION } from "@/lib/build-info";
import { useT } from "@/lib/i18n";
import { isIOS, isIPadOS } from "@/lib/platform";
import { useMobileRemote } from "./mobile-remote";
import { useRegisterSheet } from "./mobile-sheet-lock";
import { RendererSheet } from "./renderer-sheet";

export function MobileDeviceSwitcher() {
  const t = useT();
  const { connected, snapshot } = useMobileRemote();
  const [open, setOpen] = useState(false);
  useRegisterSheet(open);

  const defaultLocalLabel = isIPadOS() ? t("This iPad") : isIOS() ? t("This iPhone") : t("This Device");
  const rawLabel = snapshot.target.label?.trim();
  const isGenericPc = !rawLabel || rawLabel.toLowerCase() === "this pc";
  const label = connected ? rawLabel || t("Remote") : isGenericPc ? defaultLocalLabel : rawLabel;
  const version = snapshot.hostVersion ?? APP_VERSION;

  return (
    <>
      <button
        type="button"
        aria-label={t("Playing on {device}. Change device", { device: label })}
        onClick={() => setOpen(true)}
        className="ios-liquid-glass flex h-10 max-w-full items-center gap-2 rounded-full pe-2.5 ps-1.5 text-white transition-transform duration-150 active:scale-[0.97]"
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/[0.14] text-white/90">
          {connected ? <MonitorSmartphone size={15} strokeWidth={2} /> : <Smartphone size={15} strokeWidth={2} />}
        </span>
        <span className="min-w-0 truncate text-[13px] font-semibold">{label}</span>
        <span className="shrink-0 rounded-full bg-white/[0.12] px-2 py-0.5 text-[10.5px] font-semibold text-white/75">
          {connected ? version : t("Standalone")}
        </span>
      </button>
      <RendererSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}
