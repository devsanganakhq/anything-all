import { data } from 'react-router';
import BrandedPage from '@/components/share/BrandedPage';

export function loader() {
  return data(null, { status: 404 });
}

export default function NotFoundPage() {
  return (
    <BrandedPage>
      <h1 className="text-3xl mb-4">Page not found</h1>
      <p className="mb-6">
        This link doesn’t match anything on Heathland Links. Please check it and
        try again.
      </p>
      <a
        href="heathlandlinks://"
        className="inline-block rounded-lg bg-[#1B3828] text-white px-6 py-3"
      >
        Open Heathland Links
      </a>
    </BrandedPage>
  );
}
