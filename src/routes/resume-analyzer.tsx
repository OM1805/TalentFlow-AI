import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { FileUp, Info, Loader2, ShieldCheck, X } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { PageHeading, PageShell } from "@/components/layout/PageShell";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { careerFields } from "@/lib/mock-data";

export const Route = createFileRoute("/resume-analyzer")({
  head: () => ({
    meta: [
      { title: "Resume Analyzer — upload and check your resume" },
      {
        name: "description",
        content:
          "Upload a PDF or DOCX resume, optionally name a target role, and get an ATS readiness report.",
      },
      { property: "og:title", content: "Resume Analyzer — ProofRead.career" },
      {
        property: "og:description",
        content: "Upload a PDF or DOCX resume and receive an ATS readiness report with fixes.",
      },
    ],
  }),
  component: ResumeAnalyzerPage,
});

const ACCEPTED = ".pdf,.doc,.docx";

function ResumeAnalyzerPage() {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);

  function handleFiles(files: FileList | null) {
    const next = files?.[0];
    if (!next) return;
    // Validation only — no parsing happens on the client.
    const valid = /\.(pdf|docx?|DOCX?|PDF)$/.test(next.name);
    if (!valid) {
      toast.error("Please upload a PDF or DOCX file.");
      return;
    }
    setFile(next);
  }

  function handleAnalyze() {
    if (!file) {
      toast.error("Add a resume file first.");
      return;
    }
    setAnalyzing(true);
    // Backend hook-up point: send the file, then route to the results page.
    setTimeout(() => {
      setAnalyzing(false);
      navigate({ to: "/resume-results" });
    }, 900);
  }

  return (
    <PageShell>
      <PageHeading
        eyebrow="Step 1"
        title="Resume Analyzer"
        description="Upload your resume as PDF or DOCX. A target role is optional — the report simply gets sharper when you add one."
      />

      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Upload your resume</CardTitle>
            <CardDescription>One file, up to 10 MB. PDF or DOCX.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div
              role="button"
              tabIndex={0}
              onClick={() => inputRef.current?.click()}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") inputRef.current?.click();
              }}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                handleFiles(event.dataTransfer.files);
              }}
              className={`flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-6 py-14 text-center transition-colors ${
                dragging ? "border-primary bg-primary/5" : "border-border hover:border-primary/50"
              }`}
            >
              <span className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <FileUp className="size-6" />
              </span>
              <p className="font-medium">Drag your file here, or click to browse</p>
              <p className="text-sm text-muted-foreground">Accepted formats: PDF, DOC, DOCX</p>
              <input
                ref={inputRef}
                type="file"
                accept={ACCEPTED}
                className="hidden"
                onChange={(event) => handleFiles(event.target.files)}
              />
            </div>

            {file ? (
              <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/50 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{file.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {(file.size / 1024).toFixed(0)} KB · ready to analyze
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Remove file"
                  onClick={() => setFile(null)}
                >
                  <X className="size-4" />
                </Button>
              </div>
            ) : null}

            <div className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="target-role">
                  Target role <span className="text-muted-foreground">(optional)</span>
                </Label>
                <Input id="target-role" placeholder="e.g. Registered Nurse, Site Supervisor" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="job-field">
                  Job field <span className="text-muted-foreground">(optional)</span>
                </Label>
                <Select>
                  <SelectTrigger id="job-field">
                    <SelectValue placeholder="Any field" />
                  </SelectTrigger>
                  <SelectContent>
                    {careerFields.map((item) => (
                      <SelectItem key={item} value={item}>
                        {item}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <Button size="lg" className="w-full sm:w-auto" onClick={handleAnalyze} disabled={analyzing}>
              {analyzing ? <Loader2 className="size-4 animate-spin" /> : null}
              {analyzing ? "Analyzing…" : "Analyze Resume"}
            </Button>
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Alert>
            <Info className="size-4" />
            <AlertTitle>No AI yet</AlertTitle>
            <AlertDescription>
              This screen is the front-end shell. Analysis returns mock results until the backend is
              connected.
            </AlertDescription>
          </Alert>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">What you will get</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2.5 text-sm text-muted-foreground">
                {[
                  "An ATS readiness score out of 100",
                  "Strengths worth keeping",
                  "Formatting and wording mistakes",
                  "Information that is missing",
                  "Concrete suggestions",
                  "A rewritten resume draft",
                ].map((item) => (
                  <li key={item} className="flex gap-2.5">
                    <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
                    {item}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex gap-3 pt-6 text-sm text-muted-foreground">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" />
              Your file is only used to build your report. It is never sent to employers.
            </CardContent>
          </Card>
        </div>
      </div>
    </PageShell>
  );
}
