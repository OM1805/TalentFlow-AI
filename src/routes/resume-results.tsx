import { Link, createFileRoute } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowRight,
  Copy,
  Download,
  FileSearch,
  Lightbulb,
  SearchX,
  ThumbsUp,
  TrendingUp,
} from "lucide-react";
import { toast } from "sonner";

import { InsightCard } from "@/components/common/InsightCard";
import { ScoreRing } from "@/components/common/ScoreRing";
import { PageHeading, PageShell } from "@/components/layout/PageShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { mockAnalysis } from "@/lib/mock-data";

export const Route = createFileRoute("/resume-results")({
  head: () => ({
    meta: [
      { title: "Resume analysis results — ATS score and fixes" },
      {
        name: "description",
        content:
          "Your ATS score, strengths, mistakes, missing information, suggestions and an improved resume draft.",
      },
      { property: "og:title", content: "Resume analysis results — ProofRead.career" },
      {
        property: "og:description",
        content: "Before and after ATS scores plus a rewritten resume draft.",
      },
    ],
  }),
  component: ResumeResultsPage,
});

function ResumeResultsPage() {
  const analysis = mockAnalysis;
  const delta = analysis.improvedAtsScore - analysis.atsScore;

  return (
    <PageShell>
      <PageHeading
        eyebrow="Step 2"
        title="Resume analysis results"
        description={`Placeholder report for ${analysis.fileName}${analysis.targetRole ? ` · target role: ${analysis.targetRole}` : ""}.`}
        action={
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => toast.info("Export comes later.")}>
              <Download className="size-4" />
              Export
            </Button>
            <Button asChild>
              <Link to="/interview">
                Practise interview
                <ArrowRight className="size-4" />
              </Link>
            </Button>
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">ATS score</CardTitle>
            <CardDescription>How well parsers can read and rank this resume.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col items-center gap-6 pb-8">
            <ScoreRing value={analysis.atsScore} label="Current resume" />
            <Badge variant="secondary" className="gap-1.5">
              <AlertTriangle className="size-3.5" />
              Needs attention
            </Badge>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Before / after</CardTitle>
            <CardDescription>Projected score once the suggestions are applied.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-7 pb-8">
            <div>
              <div className="mb-2 flex items-baseline justify-between">
                <span className="text-sm text-muted-foreground">Before</span>
                <span className="font-display text-xl font-semibold">{analysis.atsScore}</span>
              </div>
              <Progress value={analysis.atsScore} />
            </div>
            <div>
              <div className="mb-2 flex items-baseline justify-between">
                <span className="text-sm text-muted-foreground">After suggested fixes</span>
                <span className="font-display text-xl font-semibold text-success">
                  {analysis.improvedAtsScore}
                </span>
              </div>
              <Progress value={analysis.improvedAtsScore} />
            </div>
            <Separator />
            <div className="flex items-center gap-3 rounded-lg bg-success/10 px-4 py-3 text-sm text-success">
              <TrendingUp className="size-4 shrink-0" />
              <span>Potential gain of {delta} points — placeholder estimate.</span>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <InsightCard title="Strengths" icon={ThumbsUp} tone="success" items={analysis.strengths} />
        <InsightCard
          title="Mistakes"
          icon={AlertTriangle}
          tone="destructive"
          items={analysis.mistakes}
        />
        <InsightCard
          title="Missing information"
          icon={SearchX}
          tone="warning"
          items={analysis.missingInformation}
        />
        <InsightCard title="Suggestions" icon={Lightbulb} items={analysis.suggestions} />
      </div>

      <Card className="mt-6">
        <CardHeader className="flex-row items-start justify-between space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <FileSearch className="size-4 text-primary" />
              Improved resume content
            </CardTitle>
            <CardDescription>
              Placeholder rewrite. Generated text will replace this once the backend is connected.
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void navigator.clipboard?.writeText(analysis.improvedResume);
              toast.success("Copied the draft to your clipboard.");
            }}
          >
            <Copy className="size-4" />
            Copy
          </Button>
        </CardHeader>
        <CardContent>
          <pre className="max-h-96 overflow-auto rounded-lg bg-secondary/60 p-5 text-sm leading-relaxed whitespace-pre-wrap font-sans text-secondary-foreground">
            {analysis.improvedResume}
          </pre>
        </CardContent>
      </Card>

      <div className="mt-6 flex flex-wrap gap-3">
        <Button asChild variant="outline">
          <Link to="/resume-analyzer">Analyze another resume</Link>
        </Button>
        <Button asChild variant="ghost">
          <Link to="/history">View history</Link>
        </Button>
      </div>
    </PageShell>
  );
}
