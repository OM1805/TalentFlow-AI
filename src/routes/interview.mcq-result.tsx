import { Link, createFileRoute } from "@tanstack/react-router";
import { Clock, RotateCcw, Target } from "lucide-react";

import { ScoreRing } from "@/components/common/ScoreRing";
import { PageHeading, PageShell } from "@/components/layout/PageShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { mockMcqResult } from "@/lib/mock-data";

export const Route = createFileRoute("/interview/mcq-result")({
  head: () => ({
    meta: [
      { title: "MCQ test result — your score" },
      {
        name: "description",
        content: "Your multiple-choice test score, accuracy, time taken and a topic breakdown.",
      },
      { property: "og:title", content: "MCQ test result — ProofRead.career" },
      { property: "og:description", content: "Score, accuracy and topic-level breakdown of your test." },
    ],
  }),
  component: McqResultPage,
});

function McqResultPage() {
  const result = mockMcqResult;

  return (
    <PageShell>
      <PageHeading
        eyebrow="Result"
        title="MCQ test result"
        description="Mock scoring. Real grading arrives with the backend."
        action={
          <Button asChild variant="outline">
            <Link to="/interview/mcq">
              <RotateCcw className="size-4" />
              Retake test
            </Link>
          </Button>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Score</CardTitle>
            <CardDescription>
              {result.score} correct out of {result.total}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col items-center gap-6 pb-8">
            <ScoreRing value={result.accuracy} label="Accuracy" />
            <div className="grid w-full grid-cols-3 gap-3 text-center">
              {result.breakdown.map((item) => (
                <div key={item.label} className="rounded-lg bg-secondary/60 px-2 py-3">
                  <p className="font-display text-xl font-semibold">{item.value}</p>
                  <p className="text-xs text-muted-foreground">{item.label}</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <div className="space-y-6">
          <div className="grid gap-6 sm:grid-cols-2">
            <Card>
              <CardContent className="flex items-center gap-3 pt-6">
                <span className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Clock className="size-5" />
                </span>
                <div>
                  <p className="font-display text-xl font-semibold">{result.timeTaken}</p>
                  <p className="text-sm text-muted-foreground">Time taken of 10:00</p>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center gap-3 pt-6">
                <span className="flex size-10 items-center justify-center rounded-lg bg-accent/25 text-accent-foreground">
                  <Target className="size-5" />
                </span>
                <div>
                  <p className="font-display text-xl font-semibold">
                    {result.score}/{result.total}
                  </p>
                  <p className="text-sm text-muted-foreground">Final score</p>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Topic breakdown</CardTitle>
              <CardDescription>Placeholder groupings for your field.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {result.topics.map((topic) => (
                <div key={topic.topic}>
                  <div className="mb-2 flex items-baseline justify-between text-sm">
                    <span className="font-medium">{topic.topic}</span>
                    <span className="text-muted-foreground">
                      {topic.correct}/{topic.total}
                    </span>
                  </div>
                  <Progress value={(topic.correct / topic.total) * 100} className="h-2" />
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap gap-3">
        <Button asChild>
          <Link to="/interview/video">Try the video interview</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/history">View history</Link>
        </Button>
      </div>
    </PageShell>
  );
}
