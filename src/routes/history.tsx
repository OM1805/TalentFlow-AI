import { Link, createFileRoute } from "@tanstack/react-router";
import { CheckCircle2, FileText, ListChecks, Video } from "lucide-react";
import { useState } from "react";

import { PageHeading, PageShell } from "@/components/layout/PageShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { mockHistory, type HistoryEntry } from "@/lib/mock-data";

export const Route = createFileRoute("/history")({
  head: () => ({
    meta: [
      { title: "History — past reports and practice sessions" },
      {
        name: "description",
        content:
          "Every resume analysis, question set, MCQ test and video practice session you have run, in one list.",
      },
      { property: "og:title", content: "History — ProofRead.career" },
      {
        property: "og:description",
        content: "Revisit past resume reports and interview practice sessions.",
      },
    ],
  }),
  component: HistoryPage,
});

const typeIcon: Record<HistoryEntry["type"], typeof FileText> = {
  Resume: FileText,
  Questions: ListChecks,
  MCQ: CheckCircle2,
  Video: Video,
};

const resultPath: Record<HistoryEntry["type"], string> = {
  Resume: "/resume-results",
  Questions: "/interview/questions",
  MCQ: "/interview/mcq-result",
  Video: "/interview/video-result",
};

const filters = ["All", "Resume", "MCQ", "Video", "Questions"] as const;

function HistoryPage() {
  const [filter, setFilter] = useState<(typeof filters)[number]>("All");
  const [query, setQuery] = useState("");

  const entries = mockHistory.filter((entry) => {
    const matchesFilter = filter === "All" || entry.type === filter;
    const matchesQuery = entry.title.toLowerCase().includes(query.toLowerCase());
    return matchesFilter && matchesQuery;
  });

  return (
    <PageShell>
      <PageHeading
        eyebrow="Your activity"
        title="History"
        description="Mock records for now. Sessions will persist here once the backend is connected."
        action={
          <Button asChild>
            <Link to="/resume-analyzer">New analysis</Link>
          </Button>
        }
      />

      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs value={filter} onValueChange={(value) => setFilter(value as typeof filter)}>
          <TabsList>
            {filters.map((item) => (
              <TabsTrigger key={item} value={item}>
                {item}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Input
          placeholder="Search by title"
          className="sm:max-w-64"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      {entries.length === 0 ? (
        <Card>
          <CardContent className="py-16 text-center">
            <p className="font-medium">Nothing matches that filter</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Try a different type or clear your search.
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Type</TableHead>
                <TableHead>Title</TableHead>
                <TableHead className="hidden sm:table-cell">Date</TableHead>
                <TableHead className="hidden sm:table-cell">Result</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((entry) => {
                const Icon = typeIcon[entry.type];
                return (
                  <TableRow key={entry.id}>
                    <TableCell>
                      <span className="flex items-center gap-2 text-sm font-medium">
                        <Icon className="size-4 text-primary" />
                        {entry.type}
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className="font-medium">{entry.title}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground sm:hidden">
                        {entry.date} · {entry.score}
                      </span>
                    </TableCell>
                    <TableCell className="hidden text-sm text-muted-foreground sm:table-cell">
                      {entry.date}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <Badge variant="secondary" className="font-normal">
                        {entry.score}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button asChild variant="ghost" size="sm">
                        <Link to={resultPath[entry.type]}>View</Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}
    </PageShell>
  );
}
