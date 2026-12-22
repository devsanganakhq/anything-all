// The frame every public link page uses: logo above a single card. A new kind
// of share page should render inside this so it carries the same branding.
export default function BrandedPage({ children }) {
  return (
    <main className="min-h-screen bg-[#091811] p-6 flex flex-col items-center justify-center">
      <img
        src="/logo.png"
        alt="Heathland Links"
        width="220"
        height="220"
        className="mb-4"
      />
      <article className="max-w-xl w-full bg-white rounded-2xl border p-8 text-[#1B3828]">
        {children}
      </article>
    </main>
  );
}
