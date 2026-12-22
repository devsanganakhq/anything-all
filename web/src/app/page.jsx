import BrandedPage from "@/components/share/BrandedPage";
import {
  APP_SCHEME_URL,
  IOS_APP_STORE_URL,
  ANDROID_PLAY_STORE_URL,
} from "@/components/share/storeLinks";

export default function Page() {
  return (
    <BrandedPage>
      <p className="text-xs font-bold tracking-[0.2em] uppercase text-[#5a6e61] mb-2">
        Golf Passport &amp; Course Directory
      </p>
      <h1 className="text-3xl font-light italic text-[#1B3828] mb-3">
        Heathland Links
      </h1>
      <p className="text-sm text-[#3a4f40] leading-relaxed mb-6">
        Open the Heathland Links mobile app to track courses played, log rounds,
        write reviews, and connect with fellow golfers.
      </p>
      <a
        href={APP_SCHEME_URL}
        className="inline-block rounded-lg bg-[#1B3828] text-white px-6 py-3 text-sm font-semibold"
      >
        Open Heathland Links App
      </a>
      <div className="mt-6 pt-5 border-t border-[#E3DED5]">
        <p className="text-xs text-[#5a6e61] mb-3">
          Don&apos;t have the app yet? Download it here:
        </p>
        <div className="flex flex-wrap gap-3">
          <a
            href={IOS_APP_STORE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center rounded-lg border border-[#1B3828] text-[#1B3828] px-4 py-2 text-sm font-semibold hover:bg-[#1B3828] hover:text-white transition-colors"
          >
            App Store
          </a>
          <a
            href={ANDROID_PLAY_STORE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center rounded-lg border border-[#1B3828] text-[#1B3828] px-4 py-2 text-sm font-semibold hover:bg-[#1B3828] hover:text-white transition-colors"
          >
            Google Play
          </a>
        </div>
      </div>
    </BrandedPage>
  );
}
