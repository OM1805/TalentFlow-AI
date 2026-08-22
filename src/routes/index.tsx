import { Link, createFileRoute } from "@tanstack/react-router";
import {
  ArrowRight,
  BarChart3,
  Briefcase,
  CheckCircle2,
  FileText,
  ListChecks,
  MessageSquareQuote,
  ShieldCheck,
  Sparkles,
  Video,
} from "lucide-react";

import { PageShell } from "@/components/layout/PageShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "ProofRead.career — Resume Analyzer & Interview Coach" },
      {
        name: "description",
        content:
          "Check your resume against ATS rules and rehearse interviews with question sets, timed MCQ tests and video practice — for every profession.",
      },
      { property: "og:title", content: "ProofRead.career — Resume Analyzer & Interview Coach" },
      {
        property: "og:description",
        content:
          "ATS scoring, resume rewrites and optional interview practice for every career field, not just tech.",
      },
    ],
  }),
  component: Landing,
});

const steps = [
  {
    icon: FileText,
    title: "Upload your resume",
    body: "PDF or DOCX. Add a target role if you have one in mind — it is optional.",
  },
  {
    icon: BarChart3,
    title: "Read the analysis",
    body: "ATS score, mistakes, gaps, suggestions and a rewritten version you can copy.",
  },
  {
    icon: MessageSquareQuote,
    title: "Practise if you want to",
    body: "Interview prep is entirely optional. Pick questions, an MCQ test, or video practice.",
  },
];

const practice = [
  {
    icon: ListChecks,
    title: "Interview Questions",
    body: "Curated question sets with hints and sample structures for your field.",
  },
  {
    icon: CheckCircle2,
    title: "MCQ Test",
    body: "15 questions, 10 minutes, scored at the end so you know where you stand.",
  },
  {
    icon: Video,
    title: "Video Interview",
    body: "Answer on camera and review your delivery afterwards.",
  },
];

const fields = [
  "Healthcare",
  "Education",
  "Finance",
  "Engineering",
  "Skilled trades",
  "Hospitality",
  "Public service",
  "Design",
];

function Landing() {
  return (
    <PageShell bleed>
      <section className="hero-surface relative overflow-hidden">
        <div className="mx-auto grid w-full max-w-6xl gap-12 px-4 py-20 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:py-28">
          <div>
            <Badge className="mb-6 border-0 bg-ink-foreground/12 text-ink-foreground hover:bg-ink-foreground/12">
              <Sparkles className="size-3.5" />
              Every profession, not just tech
            </Badge>
            <h1 className="text-4xl font-semibold leading-[1.08] sm:text-5xl lg:text-6xl">
              Find out what recruiters and their software really see.
            </h1>
            <p className="mt-6 max-w-xl text-lg text-ink-foreground/75">
              Upload your resume for an ATS readiness score, plain-language fixes and a rewritten
              draft. Then rehearse the interview — only if you want to.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Button asChild size="lg" variant="secondary">
                <Link to="/resume-analyzer">
                  Analyze my resume
                  <ArrowRight className="size-4" />
                </Link>
              </Button>
              <Button
                asChild
                size="lg"
                variant="outline"
                className="border-ink-foreground/25 bg-transparent text-ink-foreground hover:bg-ink-foreground/10 hover:text-ink-foreground"
              >
                <Link to="/interview">Explore interview prep</Link>
              </Button>
            </div>
            <p className="mt-6 flex items-center gap-2 text-sm text-ink-foreground/60">
              <ShieldCheck className="size-4" />
              Your documents stay yours. Nothing is shared with employers.
            </p>
          </div>

          <div className="rounded-3xl border border-ink-foreground/12 bg-ink-foreground/[0.07] p-6 backdrop-blur-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-ink-foreground/70">Sample report</p>
              <Badge variant="secondary">Placeholder</Badge>
            </div>
            <div className="mt-6 space-y-5">
              <div>
                <div className="flex items-baseline justify-between">
                  <span className="text-sm text-ink-foreground/70">ATS score before</span>
                  <span className="font-display text-2xl font-semibold">58</span>
                </div>
                <div className="mt-2 h-2 rounded-full bg-ink-foreground/15">
                  <div className="h-2 w-[58%] rounded-full bg-ink-foreground/45" />
                </div>
              </div>
              <div>
                <div className="flex items-baseline justify-between">
                  <span className="text-sm text-ink-foreground/70">ATS score after fixes</span>
                  <span className="font-display text-2xl font-semibold">86</span>
                </div>
                <div className="mt-2 h-2 rounded-full bg-ink-foreground/15">
                  <div className="accent-bar h-2 w-[86%] rounded-full" />
                </div>
              </div>
              <ul className="space-y-2 border-t border-ink-foreground/12 pt-5 text-sm text-ink-foreground/75">
                <li>4 formatting issues found</li>
                <li>4 pieces of missing information</li>
                <li>Rewritten resume draft ready</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6">
        <h2 className="text-3xl font-semibold">How it works</h2>
        <p className="mt-3 max-w-xl text-muted-foreground">
          Three steps, and only the first one is required.
        </p>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {steps.map((step, index) => (
            <Card key={step.title} className="lift-hover">
              <CardHeader>
                <div className="mb-3 flex items-center gap-3">
                  <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <step.icon className="size-5" />
                  </span>
                  <span className="text-sm font-semibold text-muted-foreground">
                    Step {index + 1}
                  </span>
                </div>
                <CardTitle>{step.title}</CardTitle>
                <CardDescription>{step.body}</CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>
      </section>

      <section className="border-y border-border/70 bg-secondary/40">
        <div className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <Badge variant="outline" className="mb-3">
                Optional
              </Badge>
              <h2 className="text-3xl font-semibold">Interview practice, your choice</h2>
            </div>
            <Button asChild variant="ghost">
              <Link to="/interview">
                See all three
                <ArrowRight className="size-4" />
              </Link>
            </Button>
          </div>
          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {practice.map((item) => (
              <Card key={item.title} className="lift-hover">
                <CardHeader>
                  <span className="mb-3 flex size-10 items-center justify-center rounded-xl bg-accent/25 text-accent-foreground">
                    <item.icon className="size-5" />
                  </span>
                  <CardTitle>{item.title}</CardTitle>
                  <CardDescription>{item.body}</CardDescription>
                </CardHeader>
              </Card>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6">
        <div className="surface-card flex flex-col gap-6 p-8 sm:p-10 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-xl">
            <span className="mb-4 inline-flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Briefcase className="size-5" />
            </span>
            <h2 className="text-2xl font-semibold sm:text-3xl">Built for every career field</h2>
            <p className="mt-3 text-muted-foreground">
              Nurses, teachers, electricians, accountants, chefs, analysts — the checks adapt to the
              role you name.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              {fields.map((field) => (
                <Badge key={field} variant="secondary" className="font-normal">
                  {field}
                </Badge>
              ))}
            </div>
          </div>
          <Button asChild size="lg">
            <Link to="/signup">
              Create a free account
              <ArrowRight className="size-4" />
            </Link>
          </Button>
        </div>
      </section>
    </PageShell>
  );
}
