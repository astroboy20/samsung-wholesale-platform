import { cookies } from 'next/headers'

/**
 * GtmScript — Server Component.
 * Reads the `boadel_consent` cookie and renders the Google Tag Manager
 * container <script> tag only when the visitor has granted consent.
 * The GTM container ID is loaded from NEXT_PUBLIC_GTM_CONTAINER_ID.
 * Requirements: 11.1
 */
export async function GtmScript() {
  const containerId = process.env.NEXT_PUBLIC_GTM_CONTAINER_ID
  if (!containerId) return null

  const cookieStore = await cookies()
  const consent = cookieStore.get('boadel_consent')?.value

  // Only inject GTM when the visitor explicitly accepted cookies
  if (consent !== 'granted') return null

  const gtmSnippet = `
(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','${containerId}');`.trim()

  return (
    <>
      {/* GTM head snippet — fires immediately when consent is granted */}
      <script
        id="gtm-script"
        dangerouslySetInnerHTML={{ __html: gtmSnippet }}
      />
      {/* GTM noscript fallback */}
      <noscript>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <iframe
          src={`https://www.googletagmanager.com/ns.html?id=${containerId}`}
          height="0"
          width="0"
          style={{ display: 'none', visibility: 'hidden' }}
          title="Google Tag Manager"
        />
      </noscript>
    </>
  )
}
