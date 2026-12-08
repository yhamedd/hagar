"use client";

import Script from "next/script";
import { usePathname } from "next/navigation";
import { SITE } from "@/lib/site";

/** Loads the Google Ads tag on public pages only; staff screens are never measured. */
export default function GoogleTag() {
  const pathname = usePathname() || "/";
  if (pathname.startsWith("/admin") || pathname.startsWith("/technician")) return null;
  return (
    <>
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${SITE.googleAdsId}`} strategy="afterInteractive" />
      <Script id="google-tag" strategy="afterInteractive">
        {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', '${SITE.googleAdsId}');`}
      </Script>
    </>
  );
}
