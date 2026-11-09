export default function AppLoading() {
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-3 w-28 animate-pulse rounded-full bg-[#eadfd2]" />
          <div className="h-8 w-56 animate-pulse rounded-lg bg-[#e2d4c5]" />
          <div className="h-3 w-72 max-w-full animate-pulse rounded-full bg-[#eee3d8]" />
        </div>
        <div className="hidden h-9 w-32 animate-pulse rounded-xl bg-[#eadfd2] sm:block" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="card space-y-3 p-4">
            <div className="h-3 w-20 animate-pulse rounded-full bg-[#eee3d8]" />
            <div className="h-7 w-28 animate-pulse rounded-lg bg-[#e4d6c7]" />
            <div className="h-2.5 w-24 animate-pulse rounded-full bg-[#eee3d8]" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <div className="card h-72 animate-pulse bg-[#fffaf3]" />
        <div className="card h-72 animate-pulse bg-[#fffaf3]" />
      </div>
    </div>
  );
}
