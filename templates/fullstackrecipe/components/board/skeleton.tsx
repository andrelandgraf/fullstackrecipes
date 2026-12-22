import { Skeleton } from "@/components/ui/skeleton";

export function BoardSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading the board" className="p-4 sm:p-6">
      <Skeleton className="h-8 w-48" />
      <div className="mt-10 grid gap-4 md:grid-cols-3">
        {["todo", "doing", "done"].map((column) => (
          <Skeleton key={column} className="h-64 rounded-xl" />
        ))}
      </div>
    </div>
  );
}
