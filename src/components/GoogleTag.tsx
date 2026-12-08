import { SITE } from "@/lib/site";

/**
 * The Google Ads tag, written into the page's <head> as plain HTML exactly as
 * Google supplies it, so Google's own checker finds it without running the
 * app. Staff screens load the script but are never measured.
 */
export default function GoogleTag() {
  return (
    <>
      <script async src={`https://www.googletagmanager.com/gtag/js?id=${SITE.googleAdsId}`} />
      <script
        id="google-tag"
        dangerouslySetInnerHTML={{
          __html: `window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
if (!/^\\/(admin|technician)(\\/|$)/.test(location.pathname)) {
  gtag('js', new Date());
  gtag('config', '${SITE.googleAdsId}');
}`,
        }}
      />
    </>
  );
}
