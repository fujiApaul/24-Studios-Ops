import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import type { AppRouteConfig } from "@/config/navigation";

interface ModulePlaceholderPageProps {
  route: AppRouteConfig;
}

export function ModulePlaceholderPage({ route }: ModulePlaceholderPageProps) {
  const Icon = route.icon;

  return (
    <div className="w-full min-w-0">
      <PageHeader
        kicker={route.kicker}
        title={route.title}
        subtitle={route.subtitle}
      />

      <section className="rounded-md border border-[#E5E5E3] bg-card p-6 shadow-none sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-md border border-[#E5E5E3] bg-secondary text-foreground">
              <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-semibold text-foreground">
                {route.title} Module
              </p>
              <p className="text-xs text-muted-foreground">
                Route wired &amp; access-guarded
              </p>
            </div>
          </div>

          <Badge
            variant="outline"
            className="rounded-md border-brand-border bg-brand-subtle px-2.5 py-1 text-[11px] font-semibold tracking-wider text-brand uppercase"
          >
            Coming in {route.phase}
          </Badge>
        </div>

        <p className="mt-5 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          {route.subtitle} This view is currently a Phase 1 shell placeholder so
          navigation, session handling, and role guards can be verified end to
          end.
        </p>

        <div className="mt-6 border-t border-[#E5E5E3] pt-5">
          <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            Planned Scope
          </p>
          <ul className="mt-3 space-y-2.5">
            {route.highlights.map((item) => (
              <li
                key={item}
                className="flex items-start gap-2.5 text-sm text-foreground"
              >
                <span
                  className="mt-2 size-1.5 shrink-0 rounded-full bg-brand"
                  aria-hidden="true"
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
