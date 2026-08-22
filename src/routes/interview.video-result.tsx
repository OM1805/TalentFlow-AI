import { Link, createFileRoute } from "@tanstack/react-router";
import { MessageSquareQuote, RotateCcw, TriangleAlert } from "lucide-react";

import { ScoreRing } from "@/components/common/ScoreRing";
import { PageHeading, PageShell } from "@/components/layout/PageShell";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { mockVideoQuestions, mockVideoResult } from "@/lib/mock-data";

export const Route = createFileRoute("/interview/video-result")({
  head: () => ({
    meta: [
      { title: "Video interview result — delivery feedback" },
      {
        name: "description",
        content:
          "Review your video interview practice: delivery scores, transcript placeholder and feedback notes.",
      },
      { property: "og:title", content: "Video interview result — ProofRead.career" },
      {
        property: "og:description",
        content: "Delivery metrics, transcript placeholder and feedback from your practice session.",
      },
    ],
  }),
  component: VideoResultPage,
});

function VideoResultPage() {
  const result = mockVideoResult;

  return (
    <PageShell>
      <PageHeading
        eyebrow="Result"
        title="Video interview result"
        description="Mock feedback. Speech analysis and face detection are not implemented yet."
        action={
          <Button asChild variant="outline">
            <Link to="/interview/video">
              <RotateCcw className="size-4" />
              Practise again
            </Link>
          </Button>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Overall delivery</CardTitle>
            <CardDescription>Across {mockVideoQuestions.length} answers.</CardDescription>
          </CardHeader>
          <CardContent className="flex justify-center pb-8">
            <ScoreRing value={result.overall} label="Delivery score" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Breakdown</CardTitle>
            <CardDescription>Placeholder metrics per dimension.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5 pb-8">
            {result.metrics.map((metric) => (
              <div key={metric.label}>
                <div className="mb-2 flex items-baseline justify-between text-sm">
                  <span className="font-medium">{metric.label}</span>
                  <span className="text-muted-foreground">{metric.value}%</span>
                </div>
                <Progress value={metric.value} className="h-2" />
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center gap-3 space-y-0">
            <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <MessageSquareQuote className="size-4.5" />
            </span>
            <CardTitle className="text-base">Feedback notes</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2.5 text-sm text-muted-foreground">
              {result.feedback.map((item) => (
                <li key={item} className="flex gap-2.5">
                  <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
                  {item}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Transcript</CardTitle>
            <CardDescription>Awaiting speech-to-text.</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="rounded-lg bg-secondary/60 p-4 text-sm leading-relaxed text-muted-foreground">
              {result.transcriptPlaceholder}
            </p>
          </CardContent>
        </Card>
      </div>

      <Alert className="mt-6">
        <TriangleAlert className="size-4" />
        <AlertTitle>Warnings recorded</AlertTitle>
        <AlertDescription>
          Placeholder: 2 out-of-frame events and 1 long silence would be listed here.
        </AlertDescription>
      </Alert>

      <div className="mt-6 flex flex-wrap gap-3">
        <Button asChild>
          <Link to="/history">View history</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/interview">Other practice modes</Link>
        </Button>
      </div>
    </PageShell>
  );
}
