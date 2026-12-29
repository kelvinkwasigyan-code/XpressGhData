export default function Loading() {
  return (
    <div className="max-w-5xl mx-auto px-4 py-10 space-y-5 animate-pulse" aria-busy="true" aria-label="Loading">
      <div className="h-12 w-full max-w-lg mx-auto rounded-full bg-slate-200/70" />
      <div className="h-14 w-full rounded-2xl bg-slate-200/60" />
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-32 rounded-[20px] bg-white/80 border border-slate-200/70" />
        ))}
      </div>
    </div>
  );
}