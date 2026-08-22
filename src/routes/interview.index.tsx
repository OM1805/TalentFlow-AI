import { Link, createFileRoute } from "@tanstack/react-router";
import { CheckCircle2, Info, ListChecks, Video } from "lucide-react";

import { OptionCard } from "@/components/common/OptionCard";
import { PageHeading, PageShell } from "@/components/layout/PageShell";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/interview/")({
  head: () => ({
    meta: [
      { title: "Interview preparation — optional practice modes" },
      {
        name: "description",
        content:
          "Optional interview practice: curated question sets, a timed 15-question MCQ test, or a video interview simulation.",
      },
      { property: "og:title", content: "Interview preparation — ProofRead.career" },
      {
        property: "og:description",
        content: "Three optional practice modes: questions, timed MCQ test, or video interview.",
      },
    ],
  }),
  component: InterviewPrepPage,
});

function InterviewPrepPage() {
  return (
    <PageShell>
      <PageHeading
        eyebrow="Optional step"
        title="Interview preparation"
        description="Entirely optional. Your resume report stands on its own — pick a practice mode only if you want to rehearse."
        action={
          <Button asChild variant="outline">
            <Link to="/resume-results">Back to my report</Link>
          </Button>
        }
      />

      <Alert className="mb-8">
        <Info className="size-4" />
        <AlertTitle>You can skip all of this</AlertTitle>
        <AlertDescription>
          Nothing below is required, and you can leave a session halfway through without losing your
          resume analysis.
        </AlertDescription>
      </Alert>

      <div className="grid gap-5 md:grid-cols-3">
        <OptionCard
          icon={ListChecks}
          title="Interview Questions"
          description="Read through likely questions for your field with hints and answer structures."
          meta={["No timer", "Self-paced", "Any profession"]}
          to="/interview/questions"
          cta="Browse questions"
        />
        <OptionCard
          icon={CheckCircle2}
          title="MCQ Test"
          description="A short knowledge check scored at the end so you can see where you stand."
          meta={["15 questions", "10 minutes", "Scored"]}
          to="/interview/mcq"
          cta="Start test"
        />
        <OptionCard
          icon={Video}
          title="Video Interview"
          description="Answer spoken questions on camera and review your delivery afterwards."
          meta={["Camera", "Microphone", "Recorded"]}
          to="/interview/video"
          cta="Set up camera"
        />
      </div>
    </PageShell>
  );
}
