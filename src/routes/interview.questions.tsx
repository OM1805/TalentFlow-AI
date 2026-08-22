import { Link, createFileRoute } from "@tanstack/react-router";
import { Lightbulb, ListChecks } from "lucide-react";
import { useState } from "react";

import { PageHeading, PageShell } from "@/components/layout/PageShell";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { careerFields, mockQuestions } from "@/lib/mock-data";

export const Route = createFileRoute("/interview/questions")({
  head: () => ({
    meta: [
      { title: "Interview questions — practice set" },
      {
        name: "description",
        content:
          "Browse likely interview questions for your role with hints and answer structures. Optional and self-paced.",
      },
      { property: "og:title", content: "Interview questions — ProofRead.career" },
      {
        property: "og:description",
        content: "Behavioural, role-specific and situational questions with answer hints.",
      },
    ],
  }),
  component: QuestionsPage,
});

function QuestionsPage() {
  const [role, setRole] = useState("");

  return (
    <PageShell>
      <PageHeading
        eyebrow="Practice mode 1 of 3"
        title="Interview questions"
        description="Placeholder question set. Generated, role-specific questions arrive once the backend is connected."
        action={
          <Button asChild variant="outline">
            <Link to="/interview">All practice modes</Link>
          </Button>
        }
      />

      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="text-base">Tailor the set</CardTitle>
          <CardDescription>Both fields are optional.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-[1.4fr_1fr_auto]">
          <Input
            placeholder="Target role (e.g. Primary School Teacher)"
            value={role}
            onChange={(event) => setRole(event.target.value)}
          />
          <Select>
            <SelectTrigger>
              <SelectValue placeholder="Career field" />
            </SelectTrigger>
            <SelectContent>
              {careerFields.map((item) => (
                <SelectItem key={item} value={item}>
                  {item}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="secondary">
            <ListChecks className="size-4" />
            Refresh set
          </Button>
        </CardContent>
      </Card>

      <Accordion type="single" collapsible className="surface-card divide-y divide-border px-5">
        {mockQuestions.map((question, index) => (
          <AccordionItem key={question.id} value={question.id} className="border-0 py-1">
            <AccordionTrigger className="text-left">
              <span className="flex flex-1 items-start gap-3 pr-3">
                <span className="mt-0.5 font-display text-sm font-semibold text-muted-foreground">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="flex-1 font-medium">{question.question}</span>
                <Badge variant="secondary" className="hidden shrink-0 font-normal sm:inline-flex">
                  {question.category}
                </Badge>
              </span>
            </AccordionTrigger>
            <AccordionContent className="space-y-4 pl-9">
              <div className="flex gap-2.5 rounded-lg bg-accent/20 px-4 py-3 text-sm text-accent-foreground">
                <Lightbulb className="mt-0.5 size-4 shrink-0" />
                <span>{question.hint}</span>
              </div>
              <div>
                <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Sample answer
                </p>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {question.sampleAnswer}
                </p>
              </div>
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>

      <div className="mt-6 flex flex-wrap gap-3">
        <Button asChild>
          <Link to="/interview/mcq">Try the MCQ test</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/interview/video">Try the video interview</Link>
        </Button>
      </div>
    </PageShell>
  );
}
