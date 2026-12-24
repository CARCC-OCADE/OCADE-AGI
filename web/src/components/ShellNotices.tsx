import type { StatusResponse } from "@/lib/api";
import { MemoryPressureBanner } from "@/components/MemoryPressureBanner";
import { MultiplexStandaloneBanner } from "@/components/MultiplexStandaloneBanner";
import { ProfileScopeBanner } from "@/components/ProfileScopeBanner";
import { SharedMetricsConsentBanner } from "@/components/SharedMetricsConsentBanner";

/** The app shell's notices: the banner stack above the content. */
export function ShellNotices({ status }: { status: StatusResponse | null }) {
  return (
    <>
      <ProfileScopeBanner />
      <MemoryPressureBanner status={status} />
      <MultiplexStandaloneBanner status={status} />
      <SharedMetricsConsentBanner />
    </>
  );
}
