import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-sm space-y-4 px-6 pt-[20dvh]">
      <h1 className="text-2xl font-semibold tracking-tight">
        This page doesn&apos;t exist, or you don&apos;t have access to it
      </h1>
      <Link href="/" className="underline underline-offset-4">
        Go to your board
      </Link>
    </main>
  );
}
