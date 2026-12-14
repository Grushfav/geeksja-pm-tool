import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";

export function EmptyState({
  heading,
  body,
  actionHref,
  actionLabel,
  contact,
}: {
  heading: string;
  body: string;
  actionHref: string;
  actionLabel: string;
  contact: { name: string; email: string; title: string };
}) {
  return (
    <section className="rounded-[28px] bg-card p-6 lg:p-10" aria-labelledby="empty-heading">
      <div className="grid gap-8 lg:grid-cols-[1fr_360px]">
        <div>
          <div className="flex gap-1.5" aria-hidden="true">
            {Array.from({ length: 6 }, (_, index) => (
              <span key={index} className="h-3 w-10 rounded-full bg-muted" />
            ))}
          </div>
          <h2 id="empty-heading" className="font-display mt-6 text-[30px] leading-[1.02] font-bold lg:text-[40px]">
            {heading}
          </h2>
          <p className="mt-3 max-w-[48ch] text-[17px] leading-relaxed text-muted-foreground">{body}</p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Button asChild size="48">
              <a href={actionHref}>{actionLabel}</a>
            </Button>
            <Button asChild variant="quiet" size="48">
              <a href="/notifications">Notification settings</a>
            </Button>
          </div>
        </div>
        <div className="rounded-[24px] bg-muted p-5">
          <p className="text-[14px] font-bold text-ink-3">Your GeeksJA contact</p>
          <div className="mt-3 flex items-center gap-3">
            <Avatar name={contact.name} size={48} />
            <div>
              <div className="text-[17px] font-bold">{contact.name}</div>
              <div className="text-[14px] text-muted-foreground">{contact.title}</div>
            </div>
          </div>
          <a className="mt-4 flex h-11 items-center text-[15px] font-semibold text-link underline underline-offset-4" href={`mailto:${contact.email}`}>
            {contact.email}
          </a>
          <p className="mt-2 text-[14px] text-muted-foreground">Usually replies within a working day.</p>
        </div>
      </div>
    </section>
  );
}
