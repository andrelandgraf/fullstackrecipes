import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto w-full max-w-5xl space-y-4 px-5 pt-20">
      <h1 className="text-3xl font-semibold tracking-tight">
        There is no page here
      </h1>
      <Link href="/" className="link">
        See all recipes
      </Link>
    </main>
  );
}
