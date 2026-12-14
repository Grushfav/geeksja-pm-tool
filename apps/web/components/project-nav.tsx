import Link from "next/link";

export function ProjectNav({ projectId, projectName }: { projectId: string; projectName?: string }) {
  return (
    <nav className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
      <Link href="/projects" className="hover:text-foreground">
        All projects
      </Link>
      <Link href={`/projects/${projectId}`} className="hover:text-foreground">
        {projectName ?? "Project"}
      </Link>
      <Link href={`/projects/${projectId}/features`} className="hover:text-foreground">
        Features
      </Link>
      <Link href={`/projects/${projectId}/roadmap`} className="hover:text-foreground">
        Roadmap
      </Link>
      <Link href={`/projects/${projectId}/board`} className="hover:text-foreground">
        Board
      </Link>
      <Link href={`/projects/${projectId}/tickets`} className="hover:text-foreground">
        Tickets
      </Link>
      <Link href={`/projects/${projectId}/releases`} className="hover:text-foreground">
        Releases
      </Link>
    </nav>
  );
}
