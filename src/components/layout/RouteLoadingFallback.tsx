export function RouteLoadingFallback() {
  return (
    <div
      className="space-y-6 animate-pulse"
      role="status"
      aria-live="polite"
      aria-label="Loading page"
    >
      {/* Header skeleton */}
      <div className="space-y-2.5 border-b border-[#E5E5E3] pb-5">
        <div className="h-3 w-24 rounded-sm bg-[#F1F1EF]" />
        <div className="h-7 w-56 max-w-full rounded-sm bg-[#F1F1EF]" />
        <div className="h-4 w-80 max-w-full rounded-sm bg-[#F1F1EF]" />
      </div>

      {/* KPI cards skeleton */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="rounded-md border border-[#E5E5E3] bg-[#FFFFFF] p-4"
          >
            <div className="h-3 w-24 rounded-sm bg-[#F1F1EF]" />
            <div className="mt-3 h-7 w-32 rounded-sm bg-[#F1F1EF]" />
            <div className="mt-2 h-3 w-36 max-w-full rounded-sm bg-[#F1F1EF]" />
          </div>
        ))}
      </div>

      {/* Main content panel skeleton */}
      <div className="rounded-md border border-[#E5E5E3] bg-[#FFFFFF] p-5">
        <div className="space-y-3">
          <div className="h-4 w-44 rounded-sm bg-[#F1F1EF]" />
          <div className="h-48 w-full rounded-sm bg-[#F8F8F7]" />
        </div>
      </div>
    </div>
  );
}
