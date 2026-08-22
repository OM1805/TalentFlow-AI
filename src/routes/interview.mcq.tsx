import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Clock, Flag } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { PageHeading, PageShell } from "@/components/layout/PageShell";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { mockMcqQuestions } from "@/lib/mock-data";

export const Route = createFileRoute("/interview/mcq")({
  head: () => ({
    meta: [
      { title: "MCQ test — 15 questions in 10 minutes" },
      {
        name: "description",
        content:
          "A timed multiple-choice knowledge check: 15 questions, 10 minutes, scored when you submit.",
      },
      { property: "og:title", content: "MCQ test — ProofRead.career" },
      {
        property: "og:description",
        content: "15 placeholder questions with a 10-minute timer and a score at the end.",
      },
    ],
  }),
  component: McqTestPage,
});

const TOTAL_SECONDS = 10 * 60;

function formatTime(seconds: number) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function McqTestPage() {
  const navigate = useNavigate();
  const [remaining, setRemaining] = useState(TOTAL_SECONDS);
  const [answers, setAnswers] = useState<Record<number, string>>({});

  useEffect(() => {
    const timer = setInterval(() => {
      setRemaining((value) => (value <= 1 ? 0 : value - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (remaining === 0) {
      navigate({ to: "/interview/mcq-result" });
    }
  }, [remaining, navigate]);

  const answered = Object.keys(answers).length;
  const lowTime = remaining <= 60;
  const progress = useMemo(() => (answered / mockMcqQuestions.length) * 100, [answered]);

  return (
    <PageShell>
      <PageHeading
        eyebrow="Practice mode 2 of 3"
        title="MCQ test"
        description="Placeholder questions. Scoring is mocked until the backend is connected."
      />

      <div className="sticky top-16 z-30 mb-6 -mx-4 border-y border-border bg-background/90 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Badge
              variant={lowTime ? "destructive" : "secondary"}
              className="gap-1.5 px-3 py-1.5 font-display text-base"
            >
              <Clock className="size-4" />
              {formatTime(remaining)}
            </Badge>
            <span className="text-sm text-muted-foreground">
              {answered} of {mockMcqQuestions.length} answered
            </span>
          </div>
          <div className="flex gap-2">
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" size="sm">
                  <Flag className="size-4" />
                  End test
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>End the test now?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Unanswered questions will be marked as skipped.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Keep going</AlertDialogCancel>
                  <AlertDialogAction onClick={() => navigate({ to: "/interview/mcq-result" })}>
                    End test
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
            <Button size="sm" onClick={() => navigate({ to: "/interview/mcq-result" })}>
              Submit test
            </Button>
          </div>
        </div>
        <Progress value={progress} className="mt-3 h-1.5" />
      </div>

      <div className="space-y-5">
        {mockMcqQuestions.map((question) => (
          <Card key={question.id}>
            <CardHeader>
              <CardDescription>Question {question.id} of {mockMcqQuestions.length}</CardDescription>
              <CardTitle className="text-base font-medium leading-relaxed">
                {question.prompt}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <RadioGroup
                value={answers[question.id] ?? ""}
                onValueChange={(value) => setAnswers((prev) => ({ ...prev, [question.id]: value }))}
                className="gap-2"
              >
                {question.options.map((option, index) => {
                  const id = `q${question.id}-o${index}`;
                  return (
                    <Label
                      key={id}
                      htmlFor={id}
                      className="flex cursor-pointer items-center gap-3 rounded-lg border border-border px-4 py-3 text-sm font-normal transition-colors hover:bg-secondary/60 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5"
                    >
                      <RadioGroupItem id={id} value={option} />
                      {option}
                    </Label>
                  );
                })}
              </RadioGroup>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="mt-8 flex justify-end">
        <Button size="lg" onClick={() => navigate({ to: "/interview/mcq-result" })}>
          Submit test
        </Button>
      </div>
    </PageShell>
  );
}
