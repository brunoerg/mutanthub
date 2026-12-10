import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Code2 } from "lucide-react";
import { getCurrentUser } from "@/server/auth/session";
import { projectService } from "@/server/services/project-service";
import { AppError, isAppError } from "@/lib/errors";
import { routes } from "@/lib/routes";
import { PageContainer, PageHeader } from "@/components/shared/page-header";
import { Section } from "@/components/shared/section";
import { ErrorState } from "@/components/shared/error-states";
import { Button } from "@/components/ui/button";
import { DiffSubmitForm } from "@/components/mutants/diff-submit-form";

export const dynamic = "force-dynamic";

type Params = Promise<{ owner: string; repo: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { owner, repo } = await params;
  return { title: `Submit a mutant · ${owner}/${repo}` };
}

export default async function SubmitMutantPage({ params }: { params: Params }) {
  const { owner, repo } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(routes.signIn(routes.projectSubmit(owner, repo)));
  let project;
  try {
    project = await projectService.getBySlugOrThrow(owner, repo);
  } catch (e) {
    if (isAppError(e) && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  if (!project.isActive) {
    return (
      <PageContainer>
        <ErrorState
          error={new AppError("FORBIDDEN", "This project is inactive and accepts no new mutants.")}
          backHref={routes.project(owner, repo)}
          backLabel="Back to project"
        />
      </PageContainer>
    );
  }
  const head = await projectService.getHeadCommit(project);
  const codeHref = routes.projectCode(project.githubOwner, project.githubRepository);

  return (
    <PageContainer className="space-y-4" wide>
      <PageHeader
        eyebrow={
          <Link href={routes.project(owner, repo)} className="font-mono hover:underline">
            {project.githubOwner}/{project.githubRepository}
          </Link>
        }
        title="Submit a mutant"
        description="Share a mutation you applied and tested locally. It is listed as pending review until a reviewer approves it."
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Section title="From a git diff" description="Paste, preview, then add how you tested it">
            <DiffSubmitForm
              project={{
                id: project.id,
                owner: project.githubOwner,
                repo: project.githubRepository,
                displayName: project.displayName,
              }}
              defaultRef={head?.sha ?? project.defaultBranch}
            />
          </Section>
        </div>
        <aside className="space-y-4">
          <Section title="How it works">
            <ol className="text-muted-foreground list-decimal space-y-1.5 pl-4 text-xs">
              <li>Change one block of code in your checkout (the mutant).</li>
              <li>Build and run the tests. Note whether they still pass.</li>
              <li>
                Paste <span className="font-mono">git diff</span> here and preview it.
              </li>
              <li>Add the test command and the observed result, then submit.</li>
              <li>
                A reviewer approves it; others can then reproduce it or write a test that kills it.
              </li>
            </ol>
          </Section>
          <Section title="Or pick lines in the code">
            <p className="text-muted-foreground mb-3 text-xs">
              Browse to a file, click a line (drag for a range) and use{" "}
              <span className="font-medium">Suggest mutant</span> to type the change directly.
            </p>
            <Button asChild variant="outline" size="sm">
              <Link href={codeHref}>
                <Code2 className="size-3.5" aria-hidden /> Browse code
              </Link>
            </Button>
          </Section>
        </aside>
      </div>
    </PageContainer>
  );
}
